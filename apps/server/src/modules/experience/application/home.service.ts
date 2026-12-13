import { Injectable } from '@nestjs/common';
import type { Viewer } from '../../identity/application/viewer.service.js';
import {
  CatalogQueryService,
  type HomeRow,
  type TitleCard,
} from '../../catalog/application/catalog-query.service.js';
import { LiveCatalog } from '../../live/application/live-catalog.service.js';
import { PlaybackAvailability } from '../../playback/application/playback-availability.service.js';
import { PersonalService, type ContinueEntry } from './personal.service.js';
import { RecommendationService } from './recommendations.service.js';

const ROW_SIZE = 20;

export interface HomePage {
  continueWatching: (Omit<ContinueEntry, 'titleId'> & { title: TitleCard })[];
  rows: HomeRow[];
  liveNow: Awaited<ReturnType<LiveCatalog['onAirNow']>>;
}

/**
 * Página inicial do perfil: continuar assistindo, canais no ar agora, minha lista, o que dá para assistir aqui e
 * recomendações, seguidos das fileiras gerais do catálogo. Fileiras vazias não aparecem.
 */
@Injectable()
export class HomeService {
  constructor(
    private readonly catalog: CatalogQueryService,
    private readonly personal: PersonalService,
    private readonly recommendations: RecommendationService,
    private readonly playback: PlaybackAvailability,
    private readonly live: LiveCatalog,
  ) {}

  async home(viewer: Viewer): Promise<HomePage> {
    const [continueEntries, listIds, availableIds, recommendedIds, seedId, liveNow] =
      await Promise.all([
        this.personal.continueWatching(viewer),
        this.personal.listIds(viewer, ROW_SIZE),
        this.playback.allAvailableTitleIds(),
        this.recommendations.forProfile(viewer, ROW_SIZE),
        this.recommendations.lastWatched(viewer),
        this.live.onAirNow(viewer, ROW_SIZE),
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
    ) => {
      if (items.length)
        rows.push({ key, title, genreId: null, sourceTitle, items: items.slice(0, ROW_SIZE) });
    };
    add('my-list', 'Minha lista', await this.catalog.cardsFor(viewer, listIds));
    add('open-stream', 'Assista no Open Stream', await this.catalog.cardsFor(viewer, availableIds));
    add(
      'recommended',
      'Recomendados para você',
      await this.catalog.cardsFor(viewer, recommendedIds),
    );
    if (seedId) {
      const [seed] = await this.catalog.cardsFor(viewer, [seedId]);
      if (seed) {
        const similar = await this.recommendations.similarTo(viewer, seedId, ROW_SIZE);
        add(
          'because-watched',
          `Porque você assistiu ${seed.title}`,
          await this.catalog.cardsFor(viewer, similar),
          seed.title,
        );
      }
    }
    rows.push(...(await this.catalog.generalRows(viewer)));
    return { continueWatching, rows, liveNow };
  }
}
