import type { Db, DbExecutor } from '../platform/database/database.js';
import { SEARCH_INDEX_EVENT } from '../modules/catalog/application/title-importer.service.js';

/**
 * Remoção definitiva de títulos, canais e contas, para dados de teste e de demonstração (ADR 0033).
 * Nunca é usada pelo painel: lá, títulos e canais saem do ar (ocultar, suspender) e contas são
 * anonimizadas. Retorna os prefixos do S3 a apagar depois da transação.
 */
export async function removeTitlesAndChannels(
  trx: DbExecutor,
  { titleIds, channelIds }: { titleIds: string[]; channelIds: string[] },
): Promise<string[]> {
  if (!titleIds.length && !channelIds.length) return [];
  const licenses = await trx
    .selectFrom('licenses')
    .select('id')
    .where((eb) =>
      eb.or([
        ...(titleIds.length ? [eb('title_id', 'in', titleIds)] : []),
        ...(channelIds.length ? [eb('channel_id', 'in', channelIds)] : []),
      ]),
    )
    .execute();
  const licenseIds = licenses.map((l) => l.id);
  const assets = titleIds.length
    ? await trx
        .selectFrom('media_assets')
        .select(['id', 'master_key'])
        .where('title_id', 'in', titleIds)
        .execute()
    : [];

  // Licenças, vídeos e títulos são protegidos (RESTRICT): saem na ordem das dependências.
  if (licenseIds.length) {
    await trx.deleteFrom('playback_sessions').where('license_id', 'in', licenseIds).execute();
  }
  if (titleIds.length) {
    await trx.deleteFrom('playback_sessions').where('title_id', 'in', titleIds).execute();
    await trx.deleteFrom('media_assets').where('title_id', 'in', titleIds).execute();
  }
  if (licenseIds.length) {
    await trx.deleteFrom('license_documents').where('license_id', 'in', licenseIds).execute();
    await trx.deleteFrom('licenses').where('id', 'in', licenseIds).execute();
  }
  if (titleIds.length) {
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
  }
  // O worker derruba no MediaMTX os caminhos de canais que deixaram de existir.
  if (channelIds.length)
    await trx.deleteFrom('live_channels').where('id', 'in', channelIds).execute();

  return [
    ...assets.flatMap((a) => [`packages/${a.id}/`, a.master_key.replace(/[^/]+$/, '')]),
    ...licenseIds.map((id) => `licenses/${id}/`),
    ...channelIds.map((id) => `channels/${id}/`),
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

/** Pessoas fictícias das fixtures usam ids negativos; remove as que ficaram sem créditos. */
export async function removeOrphanFixturePeople(db: Db): Promise<void> {
  await db
    .deleteFrom('people')
    .where('tmdb_id', '<', 0)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('title_credits')
            .select('person_id')
            .whereRef('person_id', '=', 'people.id'),
        ),
      ),
    )
    .execute();
}
