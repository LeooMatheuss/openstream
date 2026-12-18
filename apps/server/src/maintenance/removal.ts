import type { Db, DbExecutor } from '../platform/database/database.js';
import { SEARCH_INDEX_EVENT } from '../modules/catalog/application/title-importer.service.js';

/**
 * Remoção definitiva de títulos, para dados de teste e de demonstração (ADR 0033). Nunca é usada
 * pelo painel: lá, títulos saem do ar (ocultar) e contas são anonimizadas. Retorna os prefixos do S3
 * a apagar depois da transação.
 */
export async function removeTitles(trx: DbExecutor, titleIds: string[]): Promise<string[]> {
  if (!titleIds.length) return [];
  const licenses = await trx
    .selectFrom('licenses')
    .select('id')
    .where('title_id', 'in', titleIds)
    .execute();
  const licenseIds = licenses.map((l) => l.id);
  const assets = await trx
    .selectFrom('media_assets')
    .select(['id', 'master_key'])
    .where('title_id', 'in', titleIds)
    .execute();

  // Licenças, vídeos e títulos são protegidos (RESTRICT): saem na ordem das dependências.
  await trx.deleteFrom('playback_sessions').where('title_id', 'in', titleIds).execute();
  await trx.deleteFrom('media_assets').where('title_id', 'in', titleIds).execute();
  if (licenseIds.length) {
    await trx.deleteFrom('license_documents').where('license_id', 'in', licenseIds).execute();
    await trx.deleteFrom('licenses').where('id', 'in', licenseIds).execute();
  }
  await trx.deleteFrom('titles').where('id', 'in', titleIds).execute();
  // O worker tira os títulos do índice de busca.
  await trx
    .insertInto('outbox_events')
    .values(
      titleIds.map((titleId) => ({
        type: SEARCH_INDEX_EVENT,
        payload: JSON.stringify({ titleId }),
      })),
    )
    .execute();

  return [
    ...assets.flatMap((a) => [`packages/${a.id}/`, a.master_key.replace(/[^/]+$/, '')]),
    ...licenseIds.map((id) => `licenses/${id}/`),
  ];
}

/**
 * Apaga contas de verdade (não anonimiza): perfis, sessões, aparelhos, histórico e reproduções saem em
 * cascata; registros que só citam a conta (auditoria, licenças criadas) ficam sem autor.
 */
export async function removeUsers(trx: DbExecutor, userIds: string[]): Promise<number> {
  if (!userIds.length) return 0;
  const result = await trx.deleteFrom('users').where('id', 'in', userIds).executeTakeFirst();
  return Number(result.numDeletedRows);
}

/** Faixa de ids do TMDB reservada às fixtures (coleções e produtoras fictícias). */
const FIXTURE_TMDB_ID_MIN = 1_999_990_000;

/**
 * Remove o que as fixtures e os testes deixam no catálogo além dos títulos: pessoas fictícias (ids
 * negativos) sem créditos, coleções e produtoras fictícias sem títulos, e franquias e tags criadas
 * pelos testes (slug `e2e-…`).
 */
/** Tags criadas pelas obras fictícias do AniList (fixtures). */
const FIXTURE_ANILIST_TAGS = ['found-family', 'shounen'];

export async function removeOrphanFixtureCatalog(db: Db): Promise<void> {
  await db
    .deleteFrom('collections')
    .where('tmdb_id', '>=', FIXTURE_TMDB_ID_MIN)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb.selectFrom('titles').select('id').whereRef('collection_id', '=', 'collections.id'),
        ),
      ),
    )
    .execute();
  await db
    .deleteFrom('companies')
    .where('tmdb_id', '>=', FIXTURE_TMDB_ID_MIN)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('title_companies')
            .select('company_id')
            .whereRef('company_id', '=', 'companies.id'),
        ),
      ),
    )
    .execute();
  // Estúdios e pessoas do AniList fictício (ids a partir de 1999990000) sem uso.
  await db
    .deleteFrom('companies')
    .where('anilist_id', '>=', FIXTURE_TMDB_ID_MIN)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('title_companies')
            .select('company_id')
            .whereRef('company_id', '=', 'companies.id'),
        ),
      ),
    )
    .execute();
  // Sugestões do AniList cujo título fictício já saiu.
  await db
    .deleteFrom('match_candidates')
    .where('source', '=', 'anilist')
    .where('suggested_title_id', 'is', null)
    .execute();
  await db.deleteFrom('franchises').where('slug', 'like', 'e2e-%').execute();
  await db.deleteFrom('tags').where('slug', 'like', 'e2e-%').execute();
  await db
    .deleteFrom('people')
    .where((eb) => eb.or([eb('tmdb_id', '<', 0), eb('anilist_id', '>=', FIXTURE_TMDB_ID_MIN)]))
    .where((eb) =>
      eb.and([
        eb.not(
          eb.exists(
            eb
              .selectFrom('title_credits')
              .select('person_id')
              .whereRef('person_id', '=', 'people.id'),
          ),
        ),
        eb.not(
          eb.exists(
            eb
              .selectFrom('title_voice_credits')
              .select('person_id')
              .whereRef('person_id', '=', 'people.id'),
          ),
        ),
      ]),
    )
    .execute();
  // Tags que só o AniList fictício cria, quando nenhum título as usa.
  await db
    .deleteFrom('tags')
    .where('slug', 'in', FIXTURE_ANILIST_TAGS)
    .where((eb) =>
      eb.not(
        eb.exists(eb.selectFrom('title_tags').select('tag_id').whereRef('tag_id', '=', 'tags.id')),
      ),
    )
    .execute();
}
