import { Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import {
  CatalogQueryService,
  type HomeRow,
  type RowReason,
  type TitleCard,
} from '../../catalog/application/catalog-query.service.js';
import { pickLocalization } from '../../catalog/application/localization.js';
import { PlaybackAvailability } from '../../playback/application/playback-availability.service.js';
import { PersonalService, type ContinueEntry } from './personal.service.js';
import { RecommendationService, type StoredRecommendation } from './recommendations.service.js';

const ROW_SIZE = 20;

export interface HomePage {
  continueWatching: (Omit<ContinueEntry, 'titleId'> & { title: TitleCard })[];
  rows: HomeRow[];
}

/**
 * Página inicial do perfil: continuar assistindo, minha lista, o que dá para assistir aqui e as
 * fileiras personalizadas (recomendados, novidades para você, porque você assistiu), seguidas das
 * fileiras gerais do catálogo. Um título aparece numa só fileira personalizada; fileiras vazias
 * não aparecem.
 */
@Injectable()
export class HomeService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly catalog: CatalogQueryService,
    private readonly personal: PersonalService,
    private readonly recommendations: RecommendationService,
    private readonly playback: PlaybackAvailability,
  ) {}

  async home(viewer: Viewer): Promise<HomePage> {
    const [continueEntries, listIds, availableIds, stored, seedId] = await Promise.all([
      this.personal.continueWatching(viewer),
      this.personal.listIds(viewer, ROW_SIZE),
      this.playback.allAvailableTitleIds(),
      this.recommendations.forProfile(viewer),
      this.recommendations.lastWatched(viewer),
    ]);
    const continueCards = new Map(
      (
        await this.catalog.cardsFor(
          viewer,
          continueEntries.map((e) => e.titleId),
        )
      ).map((c) => [c.id, c]),
    );
    const continueWatching = continueEntries.flatMap(({ titleId, ...entry }) => {
      const title = continueCards.get(titleId);
      return title ? [{ ...entry, title }] : [];
    });

    const rows: HomeRow[] = [];
    const add = (
      key: string,
      title: string,
      items: TitleCard[],
      sourceTitle: string | null = null,
      reasons?: RowReason[],
    ) => {
      if (!items.length) return;
      const shown = items.slice(0, ROW_SIZE);
      const ids = new Set(shown.map((i) => i.id));
      rows.push({
        key,
        title,
        genreId: null,
        sourceTitle,
        items: shown,
        ...(reasons ? { reasons: reasons.filter((r) => ids.has(r.titleId)) } : {}),
      });
    };
    add('my-list', 'Minha lista', await this.catalog.cardsFor(viewer, listIds));
    add('open-stream', 'Assista no Open Stream', await this.catalog.cardsFor(viewer, availableIds));

    // Fileiras personalizadas, sem repetir título entre elas.
    const used = new Set<string>();
    const visible = await this.catalog.cardsFor(
      viewer,
      stored.map((s) => s.titleId),
    );
    const visibleIds = new Set(visible.map((c) => c.id));
    const cardById = new Map(visible.map((c) => [c.id, c]));
    const recommended = stored.filter((s) => visibleIds.has(s.titleId)).slice(0, ROW_SIZE);
    recommended.forEach((s) => used.add(s.titleId));
    const fresh = stored
      .filter((s) => s.isNew && visibleIds.has(s.titleId) && !used.has(s.titleId))
      .slice(0, ROW_SIZE);
    fresh.forEach((s) => used.add(s.titleId));
    const reasons = await this.reasonNames(viewer, [...recommended, ...fresh]);
    add(
      'recommended',
      'Recomendados para você',
      recommended.map((s) => cardById.get(s.titleId)!),
      null,
      reasons,
    );
    add(
      'new-for-you',
      'Novidades para você',
      fresh.map((s) => cardById.get(s.titleId)!),
      null,
      reasons,
    );

    if (seedId) {
      const [seed] = await this.catalog.cardsFor(viewer, [seedId]);
      if (seed) {
        const similar = (
          await this.recommendations.similarTo(viewer, seedId, ROW_SIZE + used.size)
        ).filter((id) => !used.has(id));
        add(
          'because-watched',
          `Porque você assistiu ${seed.title}`,
          await this.catalog.cardsFor(viewer, similar),
          seed.title,
        );
      }
    }
    rows.push(...(await this.catalog.generalRows(viewer)));
    return { continueWatching, rows };
  }

  /** Nome de cada motivo no idioma do perfil; motivo cujo título não é mais visível some. */
  private async reasonNames(viewer: Viewer, items: StoredRecommendation[]): Promise<RowReason[]> {
    const refs = (kinds: string[]) => [
      ...new Set(
        items.flatMap((i) => (i.reason && kinds.includes(i.reason.kind) ? [i.reason.ref] : [])),
      ),
    ];
    const titleRefs = refs(['loved', 'liked', 'watched', 'listed', 'viewed']);
    const personRefs = refs(['person']);
    const studioRefs = refs(['studio']);
    const franchiseRefs = refs(['franchise']);
    const collectionRefs = refs(['collection']);
    const [titles, people, studios, franchises, collections] = await Promise.all([
      this.catalog.cardsFor(viewer, titleRefs),
      personRefs.length
        ? this.db
            .selectFrom('people')
            .select(['id', 'name'])
            .where('id', 'in', personRefs)
            .execute()
        : [],
      studioRefs.length
        ? this.db
            .selectFrom('companies')
            .select(['id', 'name'])
            .where('id', 'in', studioRefs)
            .execute()
        : [],
      franchiseRefs.length
        ? this.db
            .selectFrom('franchises')
            .select(['id', 'name'])
            .where('id', 'in', franchiseRefs)
            .execute()
        : [],
      collectionRefs.length
        ? this.db
            .selectFrom('collection_localizations')
            .select(['collection_id', 'locale', 'name'])
            .where('collection_id', 'in', collectionRefs)
            .execute()
        : [],
    ]);
    const names = new Map<string, string>();
    for (const t of titles) names.set(t.id, t.title);
    for (const p of [...people, ...studios, ...franchises]) names.set(p.id, p.name);
    for (const id of collectionRefs) {
      const name = pickLocalization(
        collections.filter((c) => c.collection_id === id),
        viewer.locale,
      )?.name;
      if (name) names.set(id, name);
    }
    return items.flatMap((i) => {
      const name = i.reason && names.get(i.reason.ref);
      return i.reason && name ? [{ titleId: i.titleId, kind: i.reason.kind, name }] : [];
    });
  }
}
