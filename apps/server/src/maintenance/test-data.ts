import type { Db } from '../platform/database/database.js';
import { removeOrphanFixtureCatalog, removeTitles, removeUsers } from './removal.js';

/** Ids do TMDB reservados aos títulos fictícios das fixtures de teste. */
export const FIXTURE_IDS = [
  'movie/1999990001',
  'movie/1999990002',
  'tv/1999990003',
  // Só do teste de experiência (E2E): vídeo próprio, sem disputar título com outros testes.
  'movie/1999990004',
  // Continuação de "Aventura no Jardim", na mesma coleção (Fase 11).
  'movie/1999990005',
  // Animes fictícios ligados ao AniList fictício (Fase 12): série pelo Wikidata, filme em revisão.
  'tv/1999990006',
  'movie/1999990007',
];

/**
 * Contas criadas pelos testes: E2E (`e2e-…`, qualquer domínio) e carga com k6
 * (`carga-…@exemplo.org`). Convenção dos testes do repositório (ADR 0033).
 */
const TEST_ACCOUNT_PATTERNS = ['e2e-%', 'carga-%@exemplo.org'];

/**
 * Remove os dados que os testes deixam no banco de desenvolvimento: as contas de teste (com perfis,
 * sessões e histórico), as denúncias que elas abriram e os títulos fictícios das fixtures (com
 * licenças e vídeos). Dados de demonstração (`demo_records`) nunca entram.
 * Retorna os totais e os prefixos do S3 a apagar.
 */
export async function removeTestData(db: Db) {
  const result = await db.transaction().execute(async (trx) => {
    const users = await trx
      .selectFrom('users')
      .select('id')
      .where((eb) => eb.or(TEST_ACCOUNT_PATTERNS.map((p) => eb('email', 'like', p))))
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('demo_records')
              .select('entity_id')
              .whereRef('entity_id', '=', 'users.id'),
          ),
        ),
      )
      .execute();
    const userIds = users.map((u) => u.id);
    const titles = await trx
      .selectFrom('title_external_ids')
      .select('title_id')
      .where('source', '=', 'tmdb')
      .where('external_id', 'in', FIXTURE_IDS)
      .execute();
    const titleIds = titles.map((t) => t.title_id);
    // Denúncias feitas pelos testes (por conta de teste ou pelo formulário público com e-mail de teste).
    const reports = await trx
      .deleteFrom('moderation_reports')
      .where((eb) =>
        eb.or([
          ...TEST_ACCOUNT_PATTERNS.map((p) => eb('claimant_email', 'like', p)),
          ...(userIds.length ? [eb('reporter_user_id', 'in', userIds)] : []),
        ]),
      )
      .executeTakeFirst();
    const prefixes = await removeTitles(trx, titleIds);
    const removedUsers = await removeUsers(trx, userIds);
    return {
      users: removedUsers,
      titles: titleIds.length,
      reports: Number(reports.numDeletedRows),
      prefixes,
    };
  });
  await removeOrphanFixtureCatalog(db);
  return result;
}

/** Só os títulos fictícios (com licenças e vídeos), para `catalog:remove-fixtures`. */
export async function removeFixtureTitles(db: Db) {
  const prefixes = await db.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom('title_external_ids')
      .select('title_id')
      .where('source', '=', 'tmdb')
      .where('external_id', 'in', FIXTURE_IDS)
      .execute();
    return removeTitles(
      trx,
      rows.map((r) => r.title_id),
    );
  });
  await removeOrphanFixtureCatalog(db);
  return prefixes;
}
