import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type {
  ModerationAction,
  ModerationEventKind,
  ModerationKind,
  ModerationReason,
  ModerationStatus,
} from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { MailService } from '../../../platform/mail/mail.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { CatalogAdminService } from '../../catalog/application/catalog-admin.service.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  normalizeEmail,
} from '../../identity/domain/opaque-token.js';
import { LicenseCheck } from '../../licensing/application/license-check.service.js';
import { LicenseService } from '../../licensing/application/license.service.js';
import { ChannelService } from '../../live/application/channel.service.js';
import {
  contentFromUrl,
  dueAt,
  isOpen,
  TAKEDOWN_CONFIRM_DAYS,
  TAKEDOWN_DUE_HOURS,
} from '../domain/moderation-rules.js';

export interface ReportInput {
  titleId?: string;
  channelId?: string;
  reason: ModerationReason;
  details?: string | null;
}

export interface TakedownInput {
  contentUrl: string;
  claimantName: string;
  claimantEmail: string;
  claimantOrganization?: string | null;
  workDescription: string;
  evidenceUrl?: string | null;
  details?: string | null;
  goodFaith: boolean;
}

export interface ModerationQuery {
  status?: ModerationStatus | 'pending';
  kind?: ModerationKind;
  titleId?: string;
  channelId?: string;
  page: number;
  pageSize: number;
}

const conflict = (code: string, detail: string) => new AppError(HttpStatus.CONFLICT, code, detail);

/**
 * Denúncias de quem assiste, pedidos de retirada de titulares (sem conta, com e-mail confirmado) e
 * a fila de análise (ADR 0023). As retiradas usam as ferramentas que já existem — ocultar título,
 * suspender canal, suspender licença — e ficam vinculadas à denúncia, para poderem ser desfeitas.
 */
@Injectable()
export class ModerationService {
  private readonly locale: string;
  private readonly web: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly catalog: CatalogAdminService,
    private readonly channels: ChannelService,
    private readonly licenses: LicenseService,
    private readonly licenseCheck: LicenseCheck,
  ) {
    this.locale = config.CATALOG_LANGUAGE;
    this.web = config.WEB_PUBLIC_URL;
  }

  // ---------- Quem assiste ----------

  /** Denúncia pelo app. Repetir a denúncia de um conteúdo ainda em análise não cria outra. */
  async report(viewer: Viewer, input: ReportInput, meta: RequestMeta) {
    const subject = await this.visibleSubject(input);
    const existing = await this.db
      .selectFrom('moderation_reports')
      .select('id')
      .where('kind', '=', 'report')
      .where('reporter_user_id', '=', viewer.userId)
      .where(subject.column, '=', subject.id)
      .where('status', 'in', ['open', 'in_review'])
      .executeTakeFirst();
    if (existing) return { id: existing.id, duplicate: true };
    return this.db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('moderation_reports')
        .values({
          kind: 'report',
          reason: input.reason,
          status: 'open',
          [subject.column]: subject.id,
          details: input.details?.trim() || null,
          reporter_user_id: viewer.userId,
          due_at: dueAt('report'),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.event(trx, id, viewer.userId, 'created', null);
      await this.audit.record(
        {
          actorUserId: viewer.userId,
          action: 'moderation.reported',
          entityType: 'moderation_report',
          entityId: id,
          metadata: { [subject.column]: subject.id, reason: input.reason },
          meta,
        },
        trx,
      );
      return { id, duplicate: false };
    });
  }

  // ---------- Titulares (página pública) ----------

  /**
   * Pedido de retirada de um titular de direitos, sem conta. Só entra na fila depois que o e-mail é
   * confirmado; até lá, nada é retirado do ar (um formulário público não derruba conteúdo sozinho).
   */
  async requestTakedown(input: TakedownInput, meta: RequestMeta) {
    if (!input.goodFaith) {
      throw Errors.badRequest('GOOD_FAITH_REQUIRED', 'Confirme a declaração de boa-fé.');
    }
    const ref = contentFromUrl(input.contentUrl);
    if (!ref) {
      throw Errors.badRequest(
        'CONTENT_URL_INVALID',
        'Cole o endereço da página do título ou do canal no Open Stream.',
      );
    }
    const subject = await this.existingSubject(ref);
    const email = normalizeEmail(input.claimantEmail);
    const { token, hash } = generateOpaqueToken();
    await this.db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('moderation_reports')
        .values({
          kind: 'takedown',
          reason: 'copyright',
          status: 'unconfirmed',
          [subject.column]: subject.id,
          details: input.details?.trim() || null,
          claimant_name: input.claimantName.trim(),
          claimant_email: email,
          claimant_organization: input.claimantOrganization?.trim() || null,
          work_description: input.workDescription.trim(),
          evidence_url: input.evidenceUrl?.trim() || null,
          confirm_token_hash: hash,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.event(trx, id, null, 'created', null);
      await this.audit.record(
        {
          actorUserId: null,
          action: 'moderation.takedown_requested',
          entityType: 'moderation_report',
          entityId: id,
          metadata: { [subject.column]: subject.id },
          meta,
        },
        trx,
      );
      const url = new URL('/retirada/confirmar', this.web);
      url.hash = `token=${token}`;
      await this.mail.enqueue(trx, email, {
        template: 'takedown-confirm',
        data: { name: input.claimantName.trim(), content: subject.name, link: url.toString() },
      });
    });
  }

  async confirmTakedown(token: string, meta: RequestMeta) {
    const row = await this.db
      .selectFrom('moderation_reports')
      .select(['id', 'status', 'claimant_name', 'claimant_email', 'title_id', 'channel_id'])
      .where('confirm_token_hash', '=', hashOpaqueToken(token))
      .where('kind', '=', 'takedown')
      .where('created_at', '>', sql<Date>`now() - make_interval(days => ${TAKEDOWN_CONFIRM_DAYS})`)
      .executeTakeFirst();
    if (!row) throw Errors.badRequest('INVALID_TOKEN', 'Link inválido ou expirado.');
    if (row.status !== 'unconfirmed') return; // Confirmar de novo não muda nada.
    const name = await this.subjectName(row);
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('moderation_reports')
        .set({
          status: 'open',
          confirmed_at: new Date(),
          due_at: dueAt('takedown'),
          confirm_token_hash: null,
        })
        .where('id', '=', row.id)
        .execute();
      await this.event(trx, row.id, null, 'confirmed', null);
      await this.audit.record(
        {
          actorUserId: null,
          action: 'moderation.takedown_confirmed',
          entityType: 'moderation_report',
          entityId: row.id,
          meta,
        },
        trx,
      );
      await this.mail.enqueue(trx, row.claimant_email!, {
        template: 'takedown-received',
        data: { name: row.claimant_name!, content: name, dueHours: TAKEDOWN_DUE_HOURS },
      });
    });
  }

  // ---------- Painel ----------

  async list(query: ModerationQuery) {
    const base = this.db
      .selectFrom('moderation_reports as r')
      .leftJoin('titles as t', 't.id', 'r.title_id')
      .leftJoin('live_channels as c', 'c.id', 'r.channel_id')
      .leftJoin('users as a', 'a.id', 'r.assigned_to')
      .$if(query.status === 'pending', (qb) => qb.where('r.status', 'in', ['open', 'in_review']))
      .$if(Boolean(query.status) && query.status !== 'pending', (qb) =>
        qb.where('r.status', '=', query.status as ModerationStatus),
      )
      // Pedidos não confirmados não são da fila (e somem em 7 dias).
      .$if(!query.status, (qb) => qb.where('r.status', '<>', 'unconfirmed'))
      .$if(Boolean(query.kind), (qb) => qb.where('r.kind', '=', query.kind!))
      .$if(Boolean(query.titleId), (qb) => qb.where('r.title_id', '=', query.titleId!))
      .$if(Boolean(query.channelId), (qb) => qb.where('r.channel_id', '=', query.channelId!));
    const [{ total }, rows] = await Promise.all([
      base.select(({ fn }) => fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
      base
        .select([
          'r.id',
          'r.kind',
          'r.reason',
          'r.status',
          'r.title_id',
          'r.channel_id',
          'c.name as channel_name',
          this.titleName().as('title_name'),
          'r.due_at',
          'r.action',
          'r.interim',
          'r.assigned_to',
          'a.display_name as assigned_name',
          'r.created_at',
        ])
        // Pendentes por prazo; o restante, mais recentes primeiro.
        .orderBy(sql`CASE WHEN r.status IN ('open', 'in_review') THEN 0 ELSE 1 END`)
        .orderBy('r.due_at', 'asc')
        .orderBy('r.id', 'desc')
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .execute(),
    ]);
    const now = Date.now();
    return {
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        reason: r.reason,
        status: r.status,
        subject: this.subjectRef(r),
        dueAt: r.due_at,
        overdue: isOpen(r.status) && r.due_at !== null && r.due_at.getTime() < now,
        action: r.action,
        interim: r.interim,
        assignedTo: r.assigned_to
          ? { id: r.assigned_to, name: r.assigned_name ?? 'Conta excluída' }
          : null,
        createdAt: r.created_at,
      })),
      total: Number(total),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(id: string, db: DbExecutor = this.db) {
    const r = await db
      .selectFrom('moderation_reports as r')
      .leftJoin('titles as t', 't.id', 'r.title_id')
      .leftJoin('live_channels as c', 'c.id', 'r.channel_id')
      .leftJoin('users as u', 'u.id', 'r.reporter_user_id')
      .leftJoin('users as a', 'a.id', 'r.assigned_to')
      .leftJoin('users as v', 'v.id', 'r.resolved_by')
      .selectAll('r')
      .select([
        'c.name as channel_name',
        'c.status as channel_status',
        't.status as title_status',
        this.titleName().as('title_name'),
        'u.display_name as reporter_name',
        'a.display_name as assigned_name',
        'v.display_name as resolved_name',
      ])
      .where('r.id', '=', id)
      .executeTakeFirst();
    if (!r) throw Errors.notFound('Denúncia não encontrada.');
    const [events, others] = await Promise.all([
      db
        .selectFrom('moderation_events as e')
        .leftJoin('users as u', 'u.id', 'e.actor_id')
        .select(['e.id', 'e.kind', 'e.body', 'e.created_at', 'e.actor_id', 'u.display_name'])
        .where('e.report_id', '=', id)
        .orderBy('e.id')
        .execute(),
      db
        .selectFrom('moderation_reports')
        .select(({ fn }) => fn.countAll<string>().as('n'))
        .where(r.title_id ? 'title_id' : 'channel_id', '=', (r.title_id ?? r.channel_id)!)
        .where('id', '<>', id)
        .where('status', 'in', ['open', 'in_review'])
        .executeTakeFirstOrThrow(),
    ]);
    const license = r.title_id
      ? (await this.licenseCheck.playableLicenses([r.title_id], db)).get(r.title_id)
      : (await this.licenseCheck.playableChannelLicenses([r.channel_id!], db)).get(r.channel_id!);
    const person = (userId: string | null, name: string | null) =>
      userId ? { id: userId, name: name ?? 'Conta excluída' } : null;
    return {
      id: r.id,
      kind: r.kind,
      reason: r.reason,
      status: r.status,
      subject: {
        ...this.subjectRef(r),
        status: (r.title_id ? r.title_status : r.channel_status) ?? 'removed',
        playableLicenseId: license?.id ?? null,
      },
      details: r.details,
      reporter: person(r.reporter_user_id, r.reporter_name),
      claimant:
        r.kind === 'takedown'
          ? {
              name: r.claimant_name!,
              email: r.claimant_email!,
              organization: r.claimant_organization,
              workDescription: r.work_description!,
              evidenceUrl: r.evidence_url,
              confirmedAt: r.confirmed_at,
            }
          : null,
      dueAt: r.due_at,
      assignedTo: person(r.assigned_to, r.assigned_name),
      action: r.action,
      actionLicenseId: r.action_license_id,
      interim: r.interim,
      resolutionNote: r.resolution_note,
      resolvedBy: person(r.resolved_by, r.resolved_name),
      resolvedAt: r.resolved_at,
      otherOpenReports: Number(others.n),
      events: events.map((e) => ({
        id: e.id,
        kind: e.kind,
        body: e.body,
        actor: person(e.actor_id, e.display_name),
        createdAt: e.created_at,
      })),
      createdAt: r.created_at,
    };
  }

  /** Assumir a análise: passa a "em análise" e fica com quem assumiu. */
  async claim(actorId: string, id: string, meta: RequestMeta) {
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (!isOpen(current.status))
        throw conflict('MODERATION_CLOSED', 'Esta denúncia já foi resolvida.');
      await trx
        .updateTable('moderation_reports')
        .set({ assigned_to: actorId, status: 'in_review' })
        .where('id', '=', id)
        .execute();
      await this.event(trx, id, actorId, 'assigned', null);
      await this.record(trx, actorId, 'moderation.claimed', id, {}, meta);
      return this.get(id, trx);
    });
  }

  async note(actorId: string, id: string, body: string, meta: RequestMeta) {
    if (!body.trim()) throw Errors.badRequest('NOTE_REQUIRED', 'Escreva a anotação.');
    return this.db.transaction().execute(async (trx) => {
      await this.lock(trx, id);
      await this.event(trx, id, actorId, 'note', body.trim());
      await this.record(trx, actorId, 'moderation.noted', id, {}, meta);
      return this.get(id, trx);
    });
  }

  /**
   * Retira o conteúdo do ar a partir da denúncia. `interim` marca a retirada cautelar (enquanto a
   * análise não termina). Cada ação reaproveita o serviço dono do conteúdo, com a própria auditoria.
   */
  async applyAction(
    actorId: string,
    id: string,
    action: ModerationAction,
    reason: string,
    interim: boolean,
    meta: RequestMeta,
  ) {
    if (!reason.trim())
      throw Errors.badRequest('ACTION_REASON_REQUIRED', 'Informe o motivo da retirada.');
    const current = await this.lock(this.db, id);
    if (!isOpen(current.status))
      throw conflict('MODERATION_CLOSED', 'Esta denúncia já foi resolvida.');
    // Reserva a ação de forma atômica: duas pessoas não retiram o mesmo conteúdo em dobro.
    const reserved = await this.db
      .updateTable('moderation_reports')
      .set({ action })
      .where('id', '=', id)
      .where('action', 'is', null)
      .where('status', 'in', ['open', 'in_review'])
      .executeTakeFirst();
    if (!Number(reserved.numUpdatedRows)) {
      throw conflict('MODERATION_ACTION_ACTIVE', 'Já há uma retirada aplicada por esta denúncia.');
    }
    const why = `Denúncia ${id}: ${reason.trim()}`;
    const link = { moderationReportId: id };
    let licenseId: string | null = null;

    try {
      if (action === 'title_hidden') {
        if (!current.title_id)
          throw Errors.badRequest('ACTION_NOT_APPLICABLE', 'A denúncia não é sobre um título.');
        await this.catalog.setStatus(actorId, current.title_id, 'hidden', why, meta);
        // Ocultar também encerra quem está assistindo.
        await this.db
          .updateTable('playback_sessions')
          .set({ ended_at: new Date(), end_reason: 'stopped' })
          .where('title_id', '=', current.title_id)
          .where('ended_at', 'is', null)
          .execute();
      } else if (action === 'channel_suspended') {
        if (!current.channel_id)
          throw Errors.badRequest('ACTION_NOT_APPLICABLE', 'A denúncia não é sobre um canal.');
        await this.channels.suspend(actorId, current.channel_id, why, meta);
      } else {
        const license = current.title_id
          ? (await this.licenseCheck.playableLicenses([current.title_id])).get(current.title_id)
          : (await this.licenseCheck.playableChannelLicenses([current.channel_id!])).get(
              current.channel_id!,
            );
        if (!license) {
          throw conflict('NO_PLAYABLE_LICENSE', 'Não há licença valendo agora para suspender.');
        }
        licenseId = license.id;
        await this.licenses.suspend(actorId, license.id, why, meta, undefined, link);
      }
    } catch (error) {
      await this.db
        .updateTable('moderation_reports')
        .set({ action: null })
        .where('id', '=', id)
        .execute();
      throw error;
    }

    return this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('moderation_reports')
        .set({
          action,
          action_license_id: licenseId,
          interim,
          status: 'in_review',
          assigned_to: current.assigned_to ?? actorId,
        })
        .where('id', '=', id)
        .execute();
      await this.event(
        trx,
        id,
        actorId,
        'action',
        `${action}${interim ? ' (cautelar)' : ''}: ${reason.trim()}`,
      );
      await this.record(
        trx,
        actorId,
        'moderation.action_applied',
        id,
        { action, interim, licenseId },
        meta,
      );
      return this.get(id, trx);
    });
  }

  /** Desfaz a retirada: o conteúdo volta (se ainda tiver licença valendo). */
  async liftAction(actorId: string, id: string, note: string | undefined, meta: RequestMeta) {
    const current = await this.lock(this.db, id);
    if (!current.action) throw conflict('NO_ACTION', 'Não há retirada aplicada por esta denúncia.');
    const link = { moderationReportId: id };
    if (current.action === 'title_hidden') {
      await this.catalog.setStatus(actorId, current.title_id!, 'published', undefined, meta);
    } else if (current.action === 'channel_suspended') {
      await this.channels.publish(actorId, current.channel_id!, meta);
    } else if (current.action_license_id) {
      await this.licenses.reinstate(
        actorId,
        current.action_license_id,
        note,
        meta,
        undefined,
        link,
      );
    }
    return this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('moderation_reports')
        .set({ action: null, action_license_id: null, interim: false })
        .where('id', '=', id)
        .execute();
      await this.event(trx, id, actorId, 'action_lifted', note?.trim() || null);
      await this.record(
        trx,
        actorId,
        'moderation.action_lifted',
        id,
        { action: current.action },
        meta,
      );
      return this.get(id, trx);
    });
  }

  /**
   * Encerra a análise. Improcedente com retirada ativa não é aceito: desfaça antes (decisão
   * explícita). Quem denunciou recebe o resultado por e-mail.
   */
  async resolve(
    actorId: string,
    id: string,
    decision: 'upheld' | 'dismissed',
    note: string,
    meta: RequestMeta,
  ) {
    if (!note.trim()) throw Errors.badRequest('RESOLUTION_NOTE_REQUIRED', 'Explique a decisão.');
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (!isOpen(current.status))
        throw conflict('MODERATION_CLOSED', 'Esta denúncia já foi resolvida.');
      if (decision === 'dismissed' && current.action) {
        throw conflict(
          'MODERATION_ACTION_ACTIVE',
          'Desfaça a retirada antes de considerar improcedente.',
        );
      }
      await trx
        .updateTable('moderation_reports')
        .set({
          status: decision,
          resolution_note: note.trim(),
          resolved_by: actorId,
          resolved_at: new Date(),
          interim: false,
        })
        .where('id', '=', id)
        .execute();
      await this.event(trx, id, actorId, 'status', `${decision}: ${note.trim()}`);
      await this.record(trx, actorId, 'moderation.resolved', id, { decision }, meta);

      const content = await this.subjectName(current, trx);
      const recipient =
        current.kind === 'takedown'
          ? { email: current.claimant_email!, name: current.claimant_name! }
          : current.reporter_user_id
            ? await trx
                .selectFrom('users')
                .select(['email', 'display_name as name'])
                .where('id', '=', current.reporter_user_id)
                .where('deleted_at', 'is', null)
                .executeTakeFirst()
            : undefined;
      if (recipient) {
        await this.mail.enqueue(trx, recipient.email, {
          template: 'moderation-resolved',
          data: { name: recipient.name, content, upheld: decision === 'upheld', note: note.trim() },
        });
      }
      return this.get(id, trx);
    });
  }

  /** Contagens para o painel inicial. */
  async counts() {
    const row = await this.db
      .selectFrom('moderation_reports')
      .select([
        sql<string>`count(*) FILTER (WHERE status IN ('open', 'in_review'))`.as('pending'),
        sql<string>`count(*) FILTER (WHERE status IN ('open', 'in_review') AND due_at < now())`.as(
          'overdue',
        ),
        sql<string>`count(*) FILTER (WHERE action IS NOT NULL AND interim)`.as('interim'),
      ])
      .executeTakeFirstOrThrow();
    return {
      pending: Number(row.pending),
      overdue: Number(row.overdue),
      interim: Number(row.interim),
    };
  }

  /** Retenção: não confirmados após 7 dias; resolvidos após 5 anos. Roda no worker. */
  static async purge(db: Db): Promise<void> {
    await db
      .deleteFrom('moderation_reports')
      .where('status', '=', 'unconfirmed')
      .where('created_at', '<', sql<Date>`now() - make_interval(days => ${TAKEDOWN_CONFIRM_DAYS})`)
      .execute();
    await db
      .deleteFrom('moderation_reports')
      .where('resolved_at', '<', sql<Date>`now() - interval '5 years'`)
      .execute();
  }

  // ---------- Apoio ----------

  private titleName() {
    return sql<string>`coalesce((
      SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
    ), t.original_title)`;
  }

  private subjectRef(r: {
    title_id: string | null;
    channel_id: string | null;
    title_name: string | null;
    channel_name: string | null;
  }) {
    return r.title_id
      ? { kind: 'title' as const, id: r.title_id, name: r.title_name ?? '(removido)' }
      : { kind: 'channel' as const, id: r.channel_id!, name: r.channel_name ?? '(removido)' };
  }

  private async subjectName(
    r: { title_id: string | null; channel_id: string | null },
    db: DbExecutor = this.db,
  ): Promise<string> {
    if (r.title_id) {
      const row = await db
        .selectFrom('titles as t')
        .select(this.titleName().as('name'))
        .where('t.id', '=', r.title_id)
        .executeTakeFirst();
      return row?.name ?? 'conteúdo removido';
    }
    const row = await db
      .selectFrom('live_channels')
      .select('name')
      .where('id', '=', r.channel_id!)
      .executeTakeFirst();
    return row?.name ?? 'canal removido';
  }

  /** Conteúdo que o perfil pode ver no app: título publicado ou canal publicado. */
  private async visibleSubject(input: { titleId?: string; channelId?: string }) {
    if (Boolean(input.titleId) === Boolean(input.channelId)) {
      throw Errors.badRequest(
        'REPORT_SUBJECT_REQUIRED',
        'Informe o título ou o canal (um dos dois).',
      );
    }
    const subject = await this.existingSubject(
      input.titleId ? { titleId: input.titleId } : { channelId: input.channelId! },
    );
    if (!subject.visible) throw Errors.notFound('Conteúdo não encontrado.');
    return subject;
  }

  private async existingSubject(ref: { titleId: string } | { channelId: string }) {
    if ('titleId' in ref) {
      const row = await this.db
        .selectFrom('titles as t')
        .select(['t.id', 't.status', this.titleName().as('name')])
        .where('t.id', '=', ref.titleId)
        .executeTakeFirst();
      if (!row) throw Errors.badRequest('CONTENT_NOT_FOUND', 'Não encontramos esse título.');
      return {
        column: 'title_id' as const,
        id: row.id,
        name: row.name,
        visible: row.status === 'published',
      };
    }
    const row = await this.db
      .selectFrom('live_channels')
      .select(['id', 'name', 'status'])
      .where('id', '=', ref.channelId)
      .executeTakeFirst();
    if (!row) throw Errors.badRequest('CONTENT_NOT_FOUND', 'Não encontramos esse canal.');
    return {
      column: 'channel_id' as const,
      id: row.id,
      name: row.name,
      visible: row.status === 'published',
    };
  }

  private async lock(db: DbExecutor, id: string) {
    const row = await db
      .selectFrom('moderation_reports')
      .selectAll()
      .where('id', '=', id)
      .$if(db !== this.db, (qb) => qb.forUpdate())
      .executeTakeFirst();
    if (!row || row.status === 'unconfirmed') throw Errors.notFound('Denúncia não encontrada.');
    return row;
  }

  private event(
    db: DbExecutor,
    reportId: string,
    actorId: string | null,
    kind: ModerationEventKind,
    body: string | null,
  ) {
    return db
      .insertInto('moderation_events')
      .values({ report_id: reportId, actor_id: actorId, kind, body })
      .execute();
  }

  private record(
    db: DbExecutor,
    actorId: string,
    action: string,
    id: string,
    metadata: Record<string, unknown>,
    meta: RequestMeta,
  ) {
    return this.audit.record(
      {
        actorUserId: actorId,
        action,
        entityType: 'moderation_report',
        entityId: id,
        metadata,
        meta,
      },
      db,
    );
  }
}
