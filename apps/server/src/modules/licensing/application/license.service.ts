import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { CcVariant, LicenseKind, LicenseStatus } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { detectDocumentType, safeFileName } from '../../../platform/storage/file-type.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { AuditService } from '../../audit/audit.service.js';
import {
  addDays,
  effectiveStatus,
  isEditable,
  playabilityProblem,
  reviewerProblem,
  submissionProblems,
  termsOf,
} from '../domain/license-rules.js';
import { LicenseCheck } from './license-check.service.js';

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export interface LicenseInput {
  kind: LicenseKind;
  ccVariant?: CcVariant | null;
  licensor: string;
  territories: string[];
  validFrom: string;
  validUntil?: string | null;
  allowsStreaming: boolean;
  allowsHosting?: boolean;
  allowsRedistribution?: boolean;
  allowsPublicPerformance?: boolean;
  allowsCommercialUse?: boolean;
  excludedTerritories?: string[];
  restrictions?: string | null;
  reviewDueOn?: string | null;
  attribution?: string | null;
  sourceUrl?: string | null;
  notes?: string | null;
}

/** Janela das pendências: licenças que vencem nos próximos dias. */
export const EXPIRING_WITHIN_DAYS = 30;

export interface LicenseQuery {
  status?: LicenseStatus;
  titleId?: string;
  channelId?: string;
  q?: string;
  page: number;
  pageSize: number;
}

const invalidState = (detail: string) =>
  new AppError(HttpStatus.CONFLICT, 'LICENSE_INVALID_STATE', detail);

/**
 * Cadastro e revisão de licenças (ADR 0015). Toda mudança é auditada na mesma transação.
 * Ciclo: rascunho → em revisão → aprovada | recusada (volta a rascunho ao editar); aprovada ⇄ suspensa;
 * aprovada ou suspensa → revogada (ADR 0024).
 */
@Injectable()
export class LicenseService {
  private readonly locale: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly storage: ObjectStorage,
    private readonly check: LicenseCheck,
  ) {
    this.locale = config.CATALOG_LANGUAGE;
  }

  private titleName() {
    return sql<string>`coalesce((
      SELECT l.title FROM title_localizations l WHERE l.title_id = t.id AND l.locale = ${this.locale}
    ), t.original_title)`;
  }

  async list(query: LicenseQuery) {
    const base = this.db
      .selectFrom('licenses as li')
      .leftJoin('titles as t', 't.id', 'li.title_id')
      .leftJoin('live_channels as c', 'c.id', 'li.channel_id')
      .$if(Boolean(query.status), (qb) => qb.where('li.status', '=', query.status!))
      .$if(Boolean(query.titleId), (qb) => qb.where('li.title_id', '=', query.titleId!))
      .$if(Boolean(query.channelId), (qb) => qb.where('li.channel_id', '=', query.channelId!))
      .$if(Boolean(query.q), (qb) =>
        qb.where(({ or, eb }) =>
          or([
            eb('t.original_title', 'ilike', `%${escapeLike(query.q!)}%`),
            eb('li.licensor', 'ilike', `%${escapeLike(query.q!)}%`),
            eb('c.name', 'ilike', `%${escapeLike(query.q!)}%`),
            eb.exists(
              eb
                .selectFrom('title_localizations as l')
                .select(sql`1`.as('x'))
                .whereRef('l.title_id', '=', 't.id')
                .where('l.title', 'ilike', `%${escapeLike(query.q!)}%`),
            ),
          ]),
        ),
      );
    const [{ total }, rows] = await Promise.all([
      base.select(({ fn }) => fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
      base
        .select([
          'li.id',
          'li.title_id',
          'li.channel_id',
          'c.name as channel_name',
          'li.kind',
          'li.cc_variant',
          'li.licensor',
          'li.territories',
          'li.valid_from',
          'li.valid_until',
          'li.allows_streaming',
          'li.allows_hosting',
          'li.excluded_territories',
          'li.restrictions',
          'li.review_due_on',
          'li.status',
          'li.updated_at',
          't.release_year',
          this.titleName().as('title_name'),
        ])
        .orderBy('li.id', 'desc')
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .execute(),
    ]);
    const today = this.check.today();
    return {
      items: rows.map((r) => ({
        id: r.id,
        title: r.title_id ? { id: r.title_id, name: r.title_name!, year: r.release_year } : null,
        channel: r.channel_id ? { id: r.channel_id, name: r.channel_name! } : null,
        kind: r.kind,
        ccVariant: r.cc_variant,
        licensor: r.licensor,
        territories: r.territories,
        validFrom: r.valid_from,
        validUntil: r.valid_until,
        status: r.status,
        effectiveStatus: effectiveStatus(
          { status: r.status, validUntil: r.valid_until, restrictions: r.restrictions },
          today,
        ),
        reviewDueOn: r.review_due_on,
        playable:
          playabilityProblem(
            {
              status: r.status,
              subject: r.channel_id ? 'channel' : 'title',
              allowsStreaming: r.allows_streaming,
              allowsHosting: r.allows_hosting,
              validFrom: r.valid_from,
              validUntil: r.valid_until,
              territories: r.territories,
              excludedTerritories: r.excluded_territories,
            },
            today,
            this.check.region,
          ) === null,
        updatedAt: r.updated_at,
      })),
      total: Number(total),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(id: string, db: DbExecutor = this.db) {
    const row = await db
      .selectFrom('licenses as li')
      .leftJoin('titles as t', 't.id', 'li.title_id')
      .leftJoin('live_channels as c', 'c.id', 'li.channel_id')
      .leftJoin('users as cu', 'cu.id', 'li.created_by')
      .leftJoin('users as su', 'su.id', 'li.submitted_by')
      .leftJoin('users as ru', 'ru.id', 'li.reviewed_by')
      .leftJoin('users as vu', 'vu.id', 'li.revoked_by')
      .leftJoin('users as pu', 'pu.id', 'li.suspended_by')
      .selectAll('li')
      .select([
        't.kind as title_kind',
        'c.name as channel_name',
        't.release_year',
        this.titleName().as('title_name'),
        'cu.display_name as created_by_name',
        'su.display_name as submitted_by_name',
        'ru.display_name as reviewed_by_name',
        'vu.display_name as revoked_by_name',
        'pu.display_name as suspended_by_name',
      ])
      .where('li.id', '=', id)
      .executeTakeFirst();
    if (!row) throw Errors.notFound('Licença não encontrada.');

    const [documents, externalIds] = await Promise.all([
      db
        .selectFrom('license_documents as d')
        .leftJoin('users as u', 'u.id', 'd.uploaded_by')
        .select([
          'd.id',
          'd.file_name',
          'd.content_type',
          'd.size_bytes',
          'd.sha256',
          'd.created_at',
          'u.display_name',
        ])
        .where('d.license_id', '=', id)
        .orderBy('d.id')
        .execute(),
      row.title_id
        ? db
            .selectFrom('title_external_ids')
            .select(['source', 'external_id', 'metadata'])
            .where('title_id', '=', row.title_id)
            .where('source', 'in', ['internet_archive', 'wikidata'])
            .execute()
        : [],
    ]);

    const person = (userId: string | null, name: string | null) =>
      userId ? { id: userId, name: name ?? 'Conta excluída' } : null;
    const today = this.check.today();
    const problem = playabilityProblem(termsOf(row), today, this.check.region);

    return {
      id: row.id,
      title: row.title_id
        ? { id: row.title_id, name: row.title_name!, year: row.release_year, kind: row.title_kind! }
        : null,
      channel: row.channel_id ? { id: row.channel_id, name: row.channel_name! } : null,
      kind: row.kind,
      ccVariant: row.cc_variant,
      licensor: row.licensor,
      territories: row.territories,
      validFrom: row.valid_from,
      validUntil: row.valid_until,
      allowsStreaming: row.allows_streaming,
      allowsHosting: row.allows_hosting,
      allowsRedistribution: row.allows_redistribution,
      allowsPublicPerformance: row.allows_public_performance,
      allowsCommercialUse: row.allows_commercial_use,
      excludedTerritories: row.excluded_territories,
      restrictions: row.restrictions,
      reviewDueOn: row.review_due_on,
      attribution: row.attribution,
      sourceUrl: row.source_url,
      notes: row.notes,
      status: row.status,
      effectiveStatus: effectiveStatus(
        { status: row.status, validUntil: row.valid_until, restrictions: row.restrictions },
        today,
      ),
      playable: problem === null,
      playabilityProblem: problem,
      createdBy: person(row.created_by, row.created_by_name),
      submittedBy: person(row.submitted_by, row.submitted_by_name),
      submittedAt: row.submitted_at,
      reviewedBy: person(row.reviewed_by, row.reviewed_by_name),
      reviewedAt: row.reviewed_at,
      reviewNote: row.review_note,
      revokedBy: person(row.revoked_by, row.revoked_by_name),
      revokedAt: row.revoked_at,
      revokeReason: row.revoke_reason,
      suspendedBy: person(row.suspended_by, row.suspended_by_name),
      suspendedAt: row.suspended_at,
      suspendReason: row.suspend_reason,
      documentsPurgedAt: row.documents_purged_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      documents: documents.map((d) => ({
        id: d.id,
        fileName: d.file_name,
        contentType: d.content_type,
        sizeBytes: d.size_bytes,
        sha256: d.sha256.toString('hex'),
        uploadedBy: d.display_name,
        createdAt: d.created_at,
      })),
      // Apoio à revisão humana: o que as fontes dizem sobre a obra. Não aprova nada sozinho.
      hints: {
        archive: externalIds
          .filter((e) => e.source === 'internet_archive')
          .map((e) => ({
            identifier: e.external_id,
            url: `https://archive.org/details/${encodeURIComponent(e.external_id)}`,
            licenseUrl: (e.metadata as { licenseUrl?: string }).licenseUrl ?? null,
          })),
        copyright:
          (
            externalIds.find((e) => e.source === 'wikidata')?.metadata as
              { copyrightStatus?: { id: string; label: string }[] } | undefined
          )?.copyrightStatus ?? [],
      },
    };
  }

  /** Uma licença autoriza um título **ou** um canal ao vivo. */
  async create(
    actorId: string,
    subject: { titleId?: string; channelId?: string },
    input: LicenseInput,
    meta: RequestMeta,
  ) {
    const titleId = subject.titleId ?? null;
    const channelId = subject.channelId ?? null;
    if ((titleId === null) === (channelId === null)) {
      throw Errors.badRequest(
        'LICENSE_SUBJECT_REQUIRED',
        'Informe o título ou o canal da licença (um dos dois).',
      );
    }
    if (titleId) {
      const title = await this.db
        .selectFrom('titles')
        .select('id')
        .where('id', '=', titleId)
        .executeTakeFirst();
      if (!title) throw Errors.badRequest('TITLE_NOT_FOUND', 'Título não encontrado no catálogo.');
    } else {
      const channel = await this.db
        .selectFrom('live_channels')
        .select('id')
        .where('id', '=', channelId!)
        .executeTakeFirst();
      if (!channel) throw Errors.badRequest('CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }
    return this.db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('licenses')
        .values({
          title_id: titleId,
          channel_id: channelId,
          ...this.columns(input),
          created_by: actorId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.created',
          entityType: 'license',
          entityId: id,
          metadata: { titleId, channelId, kind: input.kind },
          meta,
        },
        trx,
      );
      return this.get(id, trx);
    });
  }

  async update(actorId: string, id: string, input: LicenseInput, meta: RequestMeta) {
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (!isEditable(current.status)) {
        throw invalidState('Só é possível editar licenças em rascunho ou recusadas.');
      }
      await trx
        .updateTable('licenses')
        .set({ ...this.columns(input), status: 'draft' })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.updated',
          entityType: 'license',
          entityId: id,
          meta,
        },
        trx,
      );
      return this.get(id, trx);
    });
  }

  async submit(actorId: string, id: string, meta: RequestMeta) {
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (!isEditable(current.status)) {
        throw invalidState('Só licenças em rascunho ou recusadas podem ser enviadas para revisão.');
      }
      const { count } = await trx
        .selectFrom('license_documents')
        .select(({ fn }) => fn.countAll<string>().as('count'))
        .where('license_id', '=', id)
        .executeTakeFirstOrThrow();
      const problems = submissionProblems({
        kind: current.kind,
        ccVariant: current.cc_variant,
        sourceUrl: current.source_url,
        attribution: current.attribution,
        documentCount: Number(count),
      });
      if (problems.length) {
        throw Errors.badRequest('LICENSE_INCOMPLETE', problems.join(' '), [
          { field: 'license', messages: problems },
        ]);
      }
      await trx
        .updateTable('licenses')
        .set({
          status: 'in_review',
          submitted_by: actorId,
          submitted_at: new Date(),
          reviewed_by: null,
          reviewed_at: null,
          review_note: null,
        })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.submitted',
          entityType: 'license',
          entityId: id,
          meta,
        },
        trx,
      );
      return this.get(id, trx);
    });
  }

  async review(
    actorId: string,
    id: string,
    decision: 'approve' | 'reject',
    note: string | undefined,
    meta: RequestMeta,
  ) {
    if (decision === 'reject' && !note?.trim()) {
      throw Errors.badRequest('REVIEW_NOTE_REQUIRED', 'Informe o motivo da recusa.');
    }
    const requireSecond = await this.settings.get('licenses.require_second_reviewer');
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (current.status !== 'in_review') throw invalidState('A licença não está em revisão.');
      const problem = reviewerProblem(
        { createdBy: current.created_by, submittedBy: current.submitted_by },
        actorId,
        requireSecond,
      );
      if (problem) throw new AppError(HttpStatus.FORBIDDEN, 'SECOND_REVIEWER_REQUIRED', problem);
      await trx
        .updateTable('licenses')
        .set({
          status: decision === 'approve' ? 'approved' : 'rejected',
          reviewed_by: actorId,
          reviewed_at: new Date(),
          review_note: note?.trim() || null,
        })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: decision === 'approve' ? 'license.approved' : 'license.rejected',
          entityType: 'license',
          entityId: id,
          metadata: {
            titleId: current.title_id,
            channelId: current.channel_id,
            note: note?.trim() || null,
            // Registra quando a regra de quatro olhos estava desligada e a mesma pessoa aprovou.
            selfReviewed: actorId === current.created_by || actorId === current.submitted_by,
          },
          meta,
        },
        trx,
      );
      return this.get(id, trx);
    });
  }

  /** Revoga e encerra na hora as reproduções em andamento que dependiam da licença. */
  async revoke(actorId: string, id: string, reason: string, meta: RequestMeta) {
    if (!reason.trim())
      throw Errors.badRequest('REVOKE_REASON_REQUIRED', 'Informe o motivo da revogação.');
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (current.status !== 'approved' && current.status !== 'suspended')
        throw invalidState('Só licenças aprovadas ou suspensas podem ser revogadas.');
      await trx
        .updateTable('licenses')
        .set({
          status: 'revoked',
          revoked_by: actorId,
          revoked_at: new Date(),
          revoke_reason: reason.trim(),
        })
        .where('id', '=', id)
        .execute();
      const ended = await trx
        .updateTable('playback_sessions')
        .set({ ended_at: new Date(), end_reason: 'license_revoked' })
        .where('license_id', '=', id)
        .where('ended_at', 'is', null)
        .executeTakeFirst();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.revoked',
          entityType: 'license',
          entityId: id,
          metadata: {
            titleId: current.title_id,
            channelId: current.channel_id,
            reason: reason.trim(),
            playbackSessionsEnded: Number(ended.numUpdatedRows),
          },
          meta,
        },
        trx,
      );
      return this.get(id, trx);
    });
  }

  /**
   * Suspende uma licença aprovada (temporário e reversível): a reprodução para na hora. Usado pelo
   * painel de licenças e pela moderação, que passa a própria transação e registra o vínculo.
   */
  async suspend(
    actorId: string,
    id: string,
    reason: string,
    meta: RequestMeta,
    trx?: DbExecutor,
    extra: Record<string, unknown> = {},
  ) {
    if (!reason.trim())
      throw Errors.badRequest('SUSPEND_REASON_REQUIRED', 'Informe o motivo da suspensão.');
    const run = async (db: DbExecutor) => {
      const current = await this.lock(db, id);
      if (current.status !== 'approved')
        throw invalidState('Só licenças aprovadas podem ser suspensas.');
      await db
        .updateTable('licenses')
        .set({
          status: 'suspended',
          suspended_by: actorId,
          suspended_at: new Date(),
          suspend_reason: reason.trim(),
        })
        .where('id', '=', id)
        .execute();
      const ended = await db
        .updateTable('playback_sessions')
        .set({ ended_at: new Date(), end_reason: 'license_revoked' })
        .where('license_id', '=', id)
        .where('ended_at', 'is', null)
        .executeTakeFirst();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.suspended',
          entityType: 'license',
          entityId: id,
          metadata: {
            titleId: current.title_id,
            channelId: current.channel_id,
            reason: reason.trim(),
            playbackSessionsEnded: Number(ended.numUpdatedRows),
            ...extra,
          },
          meta,
        },
        db,
      );
      return this.get(id, db);
    };
    return trx ? run(trx) : this.db.transaction().execute(run);
  }

  /** Desfaz a suspensão: a licença volta a aprovada (e a valer, se a vigência permitir). */
  async reinstate(
    actorId: string,
    id: string,
    note: string | undefined,
    meta: RequestMeta,
    trx?: DbExecutor,
    extra: Record<string, unknown> = {},
  ) {
    const run = async (db: DbExecutor) => {
      const current = await this.lock(db, id);
      if (current.status !== 'suspended') throw invalidState('A licença não está suspensa.');
      await db
        .updateTable('licenses')
        .set({ status: 'approved', suspended_by: null, suspended_at: null, suspend_reason: null })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.reinstated',
          entityType: 'license',
          entityId: id,
          metadata: {
            titleId: current.title_id,
            channelId: current.channel_id,
            previousReason: current.suspend_reason,
            note: note?.trim() || null,
            ...extra,
          },
          meta,
        },
        db,
      );
      return this.get(id, db);
    };
    return trx ? run(trx) : this.db.transaction().execute(run);
  }

  /** Data de hoje e região da instância: o painel usa para a vigência (e não o relógio do navegador). */
  calendar() {
    return { today: this.check.today(), timeZone: this.check.timeZone, region: this.check.region };
  }

  /**
   * Pendências de governança: aprovadas que vencem em até 30 dias, revisões periódicas atrasadas,
   * suspensas e em revisão. Calculadas na hora (poucas linhas, com índice).
   */
  async pending() {
    const today = this.check.today();
    const limit = addDays(today, EXPIRING_WITHIN_DAYS);
    const rows = await this.db
      .selectFrom('licenses as li')
      .leftJoin('titles as t', 't.id', 'li.title_id')
      .leftJoin('live_channels as c', 'c.id', 'li.channel_id')
      .select([
        'li.id',
        'li.title_id',
        'li.channel_id',
        'c.name as channel_name',
        this.titleName().as('title_name'),
        'li.licensor',
        'li.status',
        'li.valid_until',
        'li.review_due_on',
        'li.suspended_at',
        'li.submitted_at',
      ])
      .where(({ or, and, eb }) =>
        or([
          and([
            eb('li.status', '=', 'approved'),
            eb('li.valid_until', '>=', today),
            eb('li.valid_until', '<=', limit),
          ]),
          and([
            eb('li.status', 'in', ['approved', 'suspended']),
            eb('li.review_due_on', '<=', today),
          ]),
          eb('li.status', 'in', ['suspended', 'in_review']),
        ]),
      )
      .orderBy('li.id')
      .limit(500)
      .execute();
    const item = (r: (typeof rows)[number]) => ({
      id: r.id,
      subject: r.title_id
        ? { kind: 'title' as const, id: r.title_id, name: r.title_name! }
        : { kind: 'channel' as const, id: r.channel_id!, name: r.channel_name! },
      licensor: r.licensor,
      status: r.status,
      validUntil: r.valid_until,
      reviewDueOn: r.review_due_on,
    });
    const by =
      <K extends 'valid_until' | 'review_due_on'>(key: K) =>
      (a: (typeof rows)[number], b: (typeof rows)[number]) =>
        (a[key] ?? '').localeCompare(b[key] ?? '');
    return {
      today,
      expiringWithinDays: EXPIRING_WITHIN_DAYS,
      expiring: rows
        .filter(
          (r) =>
            r.status === 'approved' &&
            r.valid_until &&
            r.valid_until >= today &&
            r.valid_until <= limit,
        )
        .sort(by('valid_until'))
        .map(item),
      reviewOverdue: rows
        .filter((r) => r.status !== 'in_review' && r.review_due_on && r.review_due_on <= today)
        .sort(by('review_due_on'))
        .map(item),
      suspended: rows.filter((r) => r.status === 'suspended').map(item),
      inReview: rows.filter((r) => r.status === 'in_review').map(item),
    };
  }

  // ----- Documentos -----

  async addDocument(
    actorId: string,
    id: string,
    fileName: string,
    data: Buffer,
    meta: RequestMeta,
  ) {
    if (!data.length) throw Errors.badRequest('DOCUMENT_EMPTY', 'O arquivo está vazio.');
    if (data.length > MAX_DOCUMENT_BYTES) {
      throw Errors.badRequest('DOCUMENT_TOO_LARGE', 'O documento deve ter no máximo 20 MB.');
    }
    const type = detectDocumentType(data);
    if (!type) {
      throw Errors.badRequest(
        'DOCUMENT_TYPE_NOT_ALLOWED',
        'Envie um PDF ou uma imagem (PNG, JPEG ou WebP).',
      );
    }
    const license = await this.db
      .selectFrom('licenses')
      .select('status')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!license) throw Errors.notFound('Licença não encontrada.');
    if (!isEditable(license.status)) {
      throw invalidState('Documentos só podem ser anexados a licenças em rascunho ou recusadas.');
    }
    // Grava o arquivo antes da linha: um objeto órfão é inofensivo; uma linha sem arquivo, não.
    const storageKey = `licenses/${id}/${randomUUID()}.${type.extension}`;
    await this.storage.put(storageKey, data, type.contentType);
    const name = safeFileName(fileName, `documento.${type.extension}`);
    return this.db.transaction().execute(async (trx) => {
      const doc = await trx
        .insertInto('license_documents')
        .values({
          license_id: id,
          storage_key: storageKey,
          file_name: name,
          content_type: type.contentType,
          size_bytes: data.length,
          sha256: createHash('sha256').update(data).digest(),
          uploaded_by: actorId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.document_added',
          entityType: 'license',
          entityId: id,
          metadata: { documentId: doc.id, fileName: name, sizeBytes: data.length },
          meta,
        },
        trx,
      );
      return this.get(id, trx);
    });
  }

  async document(id: string, documentId: string) {
    const doc = await this.db
      .selectFrom('license_documents')
      .select(['storage_key', 'file_name', 'content_type', 'size_bytes'])
      .where('id', '=', documentId)
      .where('license_id', '=', id)
      .executeTakeFirst();
    if (!doc) throw Errors.notFound('Documento não encontrado.');
    const object = await this.storage.get(doc.storage_key);
    return {
      ...object,
      fileName: doc.file_name,
      contentType: doc.content_type,
      sizeBytes: doc.size_bytes,
    };
  }

  async removeDocument(actorId: string, id: string, documentId: string, meta: RequestMeta) {
    const key = await this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (!isEditable(current.status)) {
        throw invalidState(
          'Documentos só podem ser removidos de licenças em rascunho ou recusadas.',
        );
      }
      const doc = await trx
        .deleteFrom('license_documents')
        .where('id', '=', documentId)
        .where('license_id', '=', id)
        .returning(['storage_key', 'file_name'])
        .executeTakeFirst();
      if (!doc) throw Errors.notFound('Documento não encontrado.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'license.document_removed',
          entityType: 'license',
          entityId: id,
          metadata: { documentId, fileName: doc.file_name },
          meta,
        },
        trx,
      );
      return doc.storage_key;
    });
    await this.storage.deletePrefix(key);
    return this.get(id);
  }

  private async lock(trx: DbExecutor, id: string) {
    const row = await trx
      .selectFrom('licenses')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw Errors.notFound('Licença não encontrada.');
    return row;
  }

  private columns(input: LicenseInput) {
    const territories = [...new Set(input.territories.map((t) => t.trim().toUpperCase()))];
    const excluded = [
      ...new Set((input.excludedTerritories ?? []).map((t) => t.trim().toUpperCase())),
    ];
    if (excluded.includes('WW') || excluded.some((t) => territories.includes(t))) {
      throw Errors.badRequest(
        'INVALID_TERRITORIES',
        'Territórios excluídos não podem ser WW nem repetir os autorizados.',
      );
    }
    if (input.validUntil && input.validUntil < input.validFrom) {
      throw Errors.badRequest('INVALID_LICENSE_PERIOD', 'O fim da vigência é anterior ao início.');
    }
    if (input.kind === 'creative_commons' && !input.ccVariant) {
      throw Errors.badRequest('CC_VARIANT_REQUIRED', 'Informe a variante Creative Commons.');
    }
    return {
      kind: input.kind,
      cc_variant: input.kind === 'creative_commons' ? (input.ccVariant ?? null) : null,
      licensor: input.licensor.trim(),
      territories,
      valid_from: input.validFrom,
      valid_until: input.validUntil || null,
      allows_streaming: input.allowsStreaming,
      allows_hosting: input.allowsHosting ?? true,
      allows_redistribution: input.allowsRedistribution ?? false,
      allows_public_performance: input.allowsPublicPerformance ?? false,
      allows_commercial_use: input.allowsCommercialUse ?? false,
      excluded_territories: excluded,
      restrictions: input.restrictions?.trim() || null,
      review_due_on: input.reviewDueOn || null,
      attribution: input.attribution?.trim() || null,
      source_url: input.sourceUrl?.trim() || null,
      notes: input.notes?.trim() || null,
    };
  }
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
