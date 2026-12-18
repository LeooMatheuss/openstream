import { Inject, Injectable } from '@nestjs/common';
import { sql, type Expression } from 'kysely';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { TagKind, TitleFormat } from '../../../platform/database/schema.js';
import { Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { imageUrl } from '../domain/images.js';
import {
  RELATION_ORDER,
  relationFrom,
  slugify,
  toStored,
  validateFranchiseEntries,
  type FranchiseEntryInput,
  type Relation,
} from '../domain/relations.js';
import { ExternalApiError } from '../sources/http-client.js';
import { tmdbExternalId } from '../sources/tmdb.client.js';
import { CatalogSources } from './catalog-sources.js';
import { CatalogSyncService } from './catalog-sync.service.js';
import { pickLocalization } from './localization.js';
import { SEARCH_INDEX_EVENT } from './title-importer.service.js';

const SERIES_FORMATS: TitleFormat[] = ['tv', 'tv_short', 'ova', 'ona', 'special'];
const MOVIE_FORMATS: TitleFormat[] = ['movie', 'short', 'ova', 'ona', 'special'];
/** Limite de filmes importados de uma vez a partir de uma coleção. */
const MAX_COLLECTION_IMPORT = 30;

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';

export interface TagInput {
  slug?: string | undefined;
  kind: TagKind;
  namePt: string;
  nameEn?: string | undefined;
}

export interface FranchiseInput {
  name: string;
  slug?: string | undefined;
  overview?: string | null | undefined;
}

/**
 * Curadoria do catálogo no painel (Fase 11, ADR 0035): anime e formato, tags, relações entre
 * títulos, franquias com três ordens e coleções do TMDB. Toda mudança é auditada e reindexa a busca.
 */
@Injectable()
export class CatalogCurationService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly sources: CatalogSources,
    private readonly sync: CatalogSyncService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Títulos ----------

  /** Curadoria de um título: anime, formato, coleção, tags, relações e franquias. */
  async titleCuration(id: string) {
    const title = await this.db
      .selectFrom('titles')
      .select([
        'id',
        'kind',
        'is_anime',
        'format',
        'collection_id',
        'attributes_curated',
        'tags_curated',
      ])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!title) throw Errors.notFound('Título não encontrado.');
    const [tags, relations, franchises, collection] = await Promise.all([
      this.db
        .selectFrom('title_tags as tt')
        .innerJoin('tags as g', 'g.id', 'tt.tag_id')
        .select(['g.id', 'g.slug', 'g.kind', 'tt.source'])
        .select((eb) => this.tagName(eb.ref('g.id')).as('name'))
        .where('tt.title_id', '=', id)
        .orderBy('g.slug')
        .execute(),
      this.db
        .selectFrom('title_relations')
        .select(['from_title_id', 'to_title_id', 'relation', 'source'])
        .where((eb) => eb.or([eb('from_title_id', '=', id), eb('to_title_id', '=', id)]))
        .execute(),
      this.db
        .selectFrom('franchise_titles as ft')
        .innerJoin('franchises as f', 'f.id', 'ft.franchise_id')
        .select(['f.id', 'f.name'])
        .where('ft.title_id', '=', id)
        .orderBy('f.name')
        .execute(),
      title.collection_id ? this.collectionSummary(title.collection_id) : null,
    ]);
    const related = relations.map((r) => ({ ...relationFrom(id, r), source: r.source }));
    const names = await this.titleNames(related.map((r) => r.otherTitleId));
    return {
      id: title.id,
      kind: title.kind,
      isAnime: title.is_anime,
      format: title.format,
      attributesCurated: title.attributes_curated,
      tagsCurated: title.tags_curated,
      collection,
      tags: tags.map((t) => ({
        id: t.id,
        slug: t.slug,
        kind: t.kind,
        name: t.name ?? t.slug,
        source: t.source,
      })),
      relations: related
        .map((r) => ({
          relation: r.relation,
          source: r.source,
          title: names.get(r.otherTitleId)!,
        }))
        .sort((a, b) => RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation]),
      franchises,
    };
  }

  async setAttributes(
    actorId: string,
    id: string,
    input: { isAnime: boolean; format: TitleFormat | null },
    meta: RequestMeta,
  ) {
    await this.db.transaction().execute(async (trx) => {
      const title = await trx
        .selectFrom('titles')
        .select(['kind', 'is_anime', 'format'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!title) throw Errors.notFound('Título não encontrado.');
      const allowed = title.kind === 'series' ? SERIES_FORMATS : MOVIE_FORMATS;
      if (input.format !== null && !allowed.includes(input.format)) {
        throw Errors.badRequest(
          'INVALID_FORMAT',
          title.kind === 'series'
            ? 'Séries aceitam os formatos TV, TV curta, OVA, ONA e especial.'
            : 'Filmes aceitam os formatos filme, curta, OVA, ONA e especial.',
        );
      }
      await trx
        .updateTable('titles')
        // Decidido no painel: o AniList não muda mais (ADR 0037).
        .set({ is_anime: input.isAnime, format: input.format, attributes_curated: true })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.title_attributes_changed',
          entityType: 'title',
          entityId: id,
          metadata: {
            before: { isAnime: title.is_anime, format: title.format },
            after: input,
          },
          meta,
        },
        trx,
      );
      await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId: id });
    });
    return this.titleCuration(id);
  }

  /**
   * Define a lista completa de tags do título. As que continuam mantêm a origem; as novas são do
   * painel. Depois disso o AniList não acrescenta nem tira tags deste título (ADR 0037).
   */
  async setTitleTags(actorId: string, id: string, tagIds: string[], meta: RequestMeta) {
    const unique = [...new Set(tagIds)];
    await this.db.transaction().execute(async (trx) => {
      await this.assertTitle(trx, id);
      if (unique.length) {
        const found = await trx.selectFrom('tags').select('id').where('id', 'in', unique).execute();
        if (found.length !== unique.length)
          throw Errors.badRequest('TAG_NOT_FOUND', 'Tag não encontrada.');
      }
      const removed = trx.deleteFrom('title_tags').where('title_id', '=', id);
      await (unique.length ? removed.where('tag_id', 'not in', unique) : removed).execute();
      if (unique.length) {
        await trx
          .insertInto('title_tags')
          .values(
            unique.map((tagId) => ({ title_id: id, tag_id: tagId, source: 'admin' as const })),
          )
          .onConflict((oc) => oc.columns(['title_id', 'tag_id']).doNothing())
          .execute();
      }
      await trx.updateTable('titles').set({ tags_curated: true }).where('id', '=', id).execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.title_tags_changed',
          entityType: 'title',
          entityId: id,
          metadata: { tagIds: unique },
          meta,
        },
        trx,
      );
      await this.outbox.publish(trx, SEARCH_INDEX_EVENT, { titleId: id });
    });
    return this.titleCuration(id);
  }

  /** Registra "o outro título é `relation` deste". Um par de títulos tem uma relação só. */
  async addRelation(
    actorId: string,
    id: string,
    otherTitleId: string,
    relation: Relation,
    meta: RequestMeta,
  ) {
    if (id === otherTitleId) {
      throw Errors.badRequest('RELATION_SELF', 'Um título não pode se relacionar consigo mesmo.');
    }
    const stored = toStored(id, otherTitleId, relation);
    try {
      await this.db.transaction().execute(async (trx) => {
        await this.assertTitle(trx, id);
        await this.assertTitle(trx, otherTitleId);
        const [a, b] = id < otherTitleId ? [id, otherTitleId] : [otherTitleId, id];
        await trx
          .deleteFrom('title_relation_dismissals')
          .where('title_a', '=', a)
          .where('title_b', '=', b)
          .execute();
        await trx
          .insertInto('title_relations')
          .values({
            from_title_id: stored.from,
            to_title_id: stored.to,
            relation: stored.relation,
            source: 'admin',
            created_by: actorId,
          })
          .execute();
        await this.audit.record(
          {
            actorUserId: actorId,
            action: 'catalog.relation_added',
            entityType: 'title',
            entityId: id,
            metadata: { otherTitleId, relation },
            meta,
          },
          trx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw Errors.conflict(
          'RELATION_EXISTS',
          'Estes títulos já estão relacionados. Remova a relação atual para trocar.',
        );
      }
      throw error;
    }
    return this.titleCuration(id);
  }

  async removeRelation(actorId: string, id: string, otherTitleId: string, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const removed = await trx
        .deleteFrom('title_relations')
        .where((eb) =>
          eb.or([
            eb.and([eb('from_title_id', '=', id), eb('to_title_id', '=', otherTitleId)]),
            eb.and([eb('from_title_id', '=', otherTitleId), eb('to_title_id', '=', id)]),
          ]),
        )
        .returning(['relation', 'source'])
        .executeTakeFirst();
      if (!removed) throw Errors.notFound('Relação não encontrada.');
      // A atualização do AniList não traz de volta uma relação removida aqui (ADR 0037).
      const [a, b] = id < otherTitleId ? [id, otherTitleId] : [otherTitleId, id];
      await trx
        .insertInto('title_relation_dismissals')
        .values({ title_a: a, title_b: b, dismissed_by: actorId })
        .onConflict((oc) => oc.doNothing())
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.relation_removed',
          entityType: 'title',
          entityId: id,
          metadata: { otherTitleId, relation: removed.relation, source: removed.source },
          meta,
        },
        trx,
      );
    });
    return this.titleCuration(id);
  }

  // ---------- Tags ----------

  async listTags() {
    const rows = await this.db
      .selectFrom('tags as g')
      .select(['g.id', 'g.slug', 'g.kind'])
      .select((eb) => [
        eb
          .selectFrom('tag_localizations')
          .select('name')
          .whereRef('tag_id', '=', 'g.id')
          .where('locale', '=', 'pt-BR')
          .as('name_pt'),
        eb
          .selectFrom('tag_localizations')
          .select('name')
          .whereRef('tag_id', '=', 'g.id')
          .where('locale', '=', 'en-US')
          .as('name_en'),
        eb
          .selectFrom('title_tags')
          .select((eb2) => eb2.fn.countAll<string>().as('n'))
          .whereRef('tag_id', '=', 'g.id')
          .as('titles'),
      ])
      .orderBy('g.kind')
      .orderBy('g.slug')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      kind: r.kind,
      namePt: r.name_pt ?? r.slug,
      nameEn: r.name_en,
      titleCount: Number(r.titles ?? 0),
    }));
  }

  async createTag(actorId: string, input: TagInput, meta: RequestMeta) {
    const slug = input.slug?.trim() || slugify(input.namePt);
    if (!slug) throw Errors.badRequest('INVALID_SLUG', 'Informe um nome com letras ou números.');
    try {
      const id = await this.db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto('tags')
          .values({ slug, kind: input.kind })
          .returning('id')
          .executeTakeFirstOrThrow();
        await this.writeTagNames(trx, id, input);
        await this.audit.record(
          {
            actorUserId: actorId,
            action: 'catalog.tag_created',
            entityType: 'tag',
            entityId: id,
            metadata: { slug, kind: input.kind },
            meta,
          },
          trx,
        );
        return id;
      });
      return (await this.listTags()).find((t) => t.id === id)!;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw Errors.conflict('TAG_EXISTS', `Já existe uma tag com o identificador "${slug}".`);
      }
      throw error;
    }
  }

  async updateTag(actorId: string, id: string, input: TagInput, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const updated = await trx
        .updateTable('tags')
        .set({ kind: input.kind })
        .where('id', '=', id)
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw Errors.notFound('Tag não encontrada.');
      await trx.deleteFrom('tag_localizations').where('tag_id', '=', id).execute();
      await this.writeTagNames(trx, id, input);
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.tag_updated',
          entityType: 'tag',
          entityId: id,
          metadata: { kind: input.kind, namePt: input.namePt },
          meta,
        },
        trx,
      );
      await this.reindexTitlesWithTag(trx, id);
    });
    return (await this.listTags()).find((t) => t.id === id)!;
  }

  async deleteTag(actorId: string, id: string, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      await this.reindexTitlesWithTag(trx, id);
      const removed = await trx
        .deleteFrom('tags')
        .where('id', '=', id)
        .returning('slug')
        .executeTakeFirst();
      if (!removed) throw Errors.notFound('Tag não encontrada.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.tag_deleted',
          entityType: 'tag',
          entityId: id,
          metadata: { slug: removed.slug },
          meta,
        },
        trx,
      );
    });
  }

  // ---------- Franquias ----------

  async listFranchises() {
    const rows = await this.db
      .selectFrom('franchises as f')
      .select(['f.id', 'f.slug', 'f.name', 'f.updated_at'])
      .select((eb) =>
        eb
          .selectFrom('franchise_titles')
          .select((eb2) => eb2.fn.countAll<string>().as('n'))
          .whereRef('franchise_id', '=', 'f.id')
          .as('titles'),
      )
      .orderBy('f.name')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      titleCount: Number(r.titles ?? 0),
      updatedAt: r.updated_at,
    }));
  }

  async getFranchise(id: string) {
    const franchise = await this.db
      .selectFrom('franchises')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!franchise) throw Errors.notFound('Franquia não encontrada.');
    const entries = await this.db
      .selectFrom('franchise_titles')
      .selectAll()
      .where('franchise_id', '=', id)
      .orderBy('release_order')
      .execute();
    const names = await this.titleNames(entries.map((e) => e.title_id));
    return {
      id: franchise.id,
      slug: franchise.slug,
      name: franchise.name,
      overview: franchise.overview,
      createdAt: franchise.created_at,
      updatedAt: franchise.updated_at,
      entries: entries.map((e) => ({
        title: names.get(e.title_id)!,
        releaseOrder: e.release_order,
        chronologicalOrder: e.chronological_order,
        recommendedOrder: e.recommended_order,
        note: e.note,
      })),
    };
  }

  async createFranchise(actorId: string, input: FranchiseInput, meta: RequestMeta) {
    const slug = input.slug?.trim() || slugify(input.name);
    if (!slug) throw Errors.badRequest('INVALID_SLUG', 'Informe um nome com letras ou números.');
    try {
      const id = await this.db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto('franchises')
          .values({
            slug,
            name: input.name.trim(),
            overview: input.overview?.trim() || null,
            created_by: actorId,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await this.audit.record(
          {
            actorUserId: actorId,
            action: 'catalog.franchise_created',
            entityType: 'franchise',
            entityId: id,
            metadata: { slug, name: input.name.trim() },
            meta,
          },
          trx,
        );
        return id;
      });
      return this.getFranchise(id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw Errors.conflict(
          'FRANCHISE_EXISTS',
          `Já existe uma franquia com o identificador "${slug}".`,
        );
      }
      throw error;
    }
  }

  async updateFranchise(actorId: string, id: string, input: FranchiseInput, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const updated = await trx
        .updateTable('franchises')
        .set({ name: input.name.trim(), overview: input.overview?.trim() || null })
        .where('id', '=', id)
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw Errors.notFound('Franquia não encontrada.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.franchise_updated',
          entityType: 'franchise',
          entityId: id,
          metadata: { name: input.name.trim() },
          meta,
        },
        trx,
      );
    });
    return this.getFranchise(id);
  }

  /** Regrava a lista inteira da franquia (títulos e as três ordens). */
  async setFranchiseTitles(
    actorId: string,
    id: string,
    entries: FranchiseEntryInput[],
    meta: RequestMeta,
  ) {
    const errors = validateFranchiseEntries(entries);
    if (errors.length) throw Errors.badRequest('INVALID_FRANCHISE_ORDER', errors.join(' '));
    await this.db.transaction().execute(async (trx) => {
      const franchise = await trx
        .selectFrom('franchises')
        .select('id')
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!franchise) throw Errors.notFound('Franquia não encontrada.');
      const ids = entries.map((e) => e.titleId);
      if (ids.length) {
        const found = await trx.selectFrom('titles').select('id').where('id', 'in', ids).execute();
        if (found.length !== ids.length)
          throw Errors.badRequest('TITLE_NOT_FOUND', 'Título não encontrado.');
      }
      const before = await trx
        .deleteFrom('franchise_titles')
        .where('franchise_id', '=', id)
        .returning('title_id')
        .execute();
      if (entries.length) {
        await trx
          .insertInto('franchise_titles')
          .values(
            entries.map((e) => ({
              franchise_id: id,
              title_id: e.titleId,
              release_order: e.releaseOrder,
              chronological_order: e.chronologicalOrder,
              recommended_order: e.recommendedOrder,
              note: e.note?.trim() || null,
            })),
          )
          .execute();
      }
      await trx
        .updateTable('franchises')
        .set({ updated_at: new Date() })
        .where('id', '=', id)
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.franchise_titles_changed',
          entityType: 'franchise',
          entityId: id,
          metadata: {
            before: before.map((b) => b.title_id),
            after: entries.map((e) => ({
              titleId: e.titleId,
              release: e.releaseOrder,
              chronological: e.chronologicalOrder,
              recommended: e.recommendedOrder,
            })),
          },
          meta,
        },
        trx,
      );
    });
    return this.getFranchise(id);
  }

  async deleteFranchise(actorId: string, id: string, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const removed = await trx
        .deleteFrom('franchises')
        .where('id', '=', id)
        .returning(['slug', 'name'])
        .executeTakeFirst();
      if (!removed) throw Errors.notFound('Franquia não encontrada.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'catalog.franchise_deleted',
          entityType: 'franchise',
          entityId: id,
          metadata: removed,
          meta,
        },
        trx,
      );
    });
  }

  // ---------- Coleções ----------

  async listCollections() {
    const rows = await this.db
      .selectFrom('collections as c')
      .select(['c.id', 'c.tmdb_id', 'c.poster_ref'])
      .select((eb) => [
        this.collectionName(eb.ref('c.id')).as('name'),
        eb
          .selectFrom('titles')
          .select((eb2) => eb2.fn.countAll<string>().as('n'))
          .whereRef('collection_id', '=', 'c.id')
          .as('titles'),
      ])
      .orderBy('name')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      tmdbId: r.tmdb_id,
      name: r.name ?? '',
      posterUrl: imageUrl(r.poster_ref, 'thumb', this.sources.images),
      titleCount: Number(r.titles ?? 0),
    }));
  }

  /** Importa do TMDB os filmes da coleção que ainda não estão no catálogo. */
  async importCollectionParts(actorId: string, id: string, meta: RequestMeta) {
    if (!this.sources.tmdb.configured) {
      throw Errors.conflict(
        'TMDB_NOT_CONFIGURED',
        'Configure TMDB_API_TOKEN no servidor para usar o TMDB.',
      );
    }
    const collection = await this.db
      .selectFrom('collections')
      .select(['id', 'tmdb_id'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!collection) throw Errors.notFound('Coleção não encontrada.');
    if (collection.tmdb_id === null) {
      throw Errors.badRequest('COLLECTION_NOT_FROM_TMDB', 'Esta coleção não veio do TMDB.');
    }
    let partIds: number[];
    try {
      partIds = (await this.sources.tmdb.fetchCollection(collection.tmdb_id)).partIds;
    } catch (error) {
      if (error instanceof ExternalApiError) {
        throw Errors.badRequest(
          'TMDB_IMPORT_FAILED',
          `Falha ao consultar o TMDB: ${error.message}`,
        );
      }
      throw error;
    }
    const externalIds = partIds.map((p) => tmdbExternalId('movie', p));
    const known = externalIds.length
      ? await this.db
          .selectFrom('title_external_ids')
          .select('external_id')
          .where('source', '=', 'tmdb')
          .where('external_id', 'in', externalIds)
          .execute()
      : [];
    const knownIds = new Set(known.map((k) => k.external_id));
    const missing = externalIds.filter((e) => !knownIds.has(e)).slice(0, MAX_COLLECTION_IMPORT);
    const imported: string[] = [];
    const failed: string[] = [];
    for (const externalId of missing) {
      try {
        const result = await this.sync.importFromTmdb(externalId);
        if (result) imported.push(result.titleId);
      } catch {
        failed.push(externalId);
      }
    }
    await this.audit.record({
      actorUserId: actorId,
      action: 'catalog.collection_parts_imported',
      entityType: 'collection',
      entityId: id,
      metadata: { imported: imported.length, failed, alreadyPresent: knownIds.size },
      meta,
    });
    return { imported: imported.length, alreadyPresent: knownIds.size, failed: failed.length };
  }

  // ---------- Auxiliares ----------

  private async assertTitle(db: DbExecutor, id: string) {
    const row = await db.selectFrom('titles').select('id').where('id', '=', id).executeTakeFirst();
    if (!row) throw Errors.notFound('Título não encontrado.');
  }

  /** Nome em português do título, para as telas do painel (que são só em pt-BR). */
  /** Referências curtas (nome em português, ano, tipo) dos títulos informados. */
  async titleNames(ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map<string, AdminTitleRef>();
    const [titles, localizations] = await Promise.all([
      this.db
        .selectFrom('titles')
        .select(['id', 'kind', 'status', 'original_title', 'release_year'])
        .where('id', 'in', unique)
        .execute(),
      this.db
        .selectFrom('title_localizations')
        .select(['title_id', 'locale', 'title'])
        .where('title_id', 'in', unique)
        .execute(),
    ]);
    return new Map(
      titles.map((t): [string, AdminTitleRef] => [
        t.id,
        {
          id: t.id,
          kind: t.kind,
          status: t.status,
          title:
            pickLocalization(
              localizations.filter((l) => l.title_id === t.id),
              'pt-BR',
            )?.title ?? t.original_title,
          year: t.release_year,
        },
      ]),
    );
  }

  private async collectionSummary(id: string) {
    const row = await this.db
      .selectFrom('collections as c')
      .select(['c.id', 'c.tmdb_id'])
      .select((eb) => this.collectionName(eb.ref('c.id')).as('name'))
      .where('c.id', '=', id)
      .executeTakeFirst();
    return row ? { id: row.id, tmdbId: row.tmdb_id, name: row.name ?? '' } : null;
  }

  private collectionName(ref: Expression<string>) {
    return this.db
      .selectFrom('collection_localizations')
      .select('name')
      .where('collection_id', '=', ref)
      .orderBy(sql`locale = 'pt-BR'`, 'desc')
      .limit(1);
  }

  private tagName(ref: Expression<string>) {
    return this.db
      .selectFrom('tag_localizations')
      .select('name')
      .where('tag_id', '=', ref)
      .orderBy(sql`locale = 'pt-BR'`, 'desc')
      .limit(1);
  }

  private async writeTagNames(db: DbExecutor, id: string, input: TagInput) {
    await db
      .insertInto('tag_localizations')
      .values([
        { tag_id: id, locale: 'pt-BR', name: input.namePt.trim() },
        ...(input.nameEn?.trim()
          ? [{ tag_id: id, locale: 'en-US', name: input.nameEn.trim() }]
          : []),
      ])
      .execute();
  }

  private async reindexTitlesWithTag(db: DbExecutor, tagId: string) {
    const titles = await db
      .selectFrom('title_tags')
      .select('title_id')
      .where('tag_id', '=', tagId)
      .execute();
    for (const t of titles) {
      await this.outbox.publish(db, SEARCH_INDEX_EVENT, { titleId: t.title_id });
    }
  }
}

export interface AdminTitleRef {
  id: string;
  kind: 'movie' | 'series';
  status: 'published' | 'hidden';
  title: string;
  year: number | null;
}
