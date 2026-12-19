import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  FRANCHISE_ORDERS,
  RELATIONS,
  type FranchiseOrder,
  type Relation,
} from '../../domain/relations.js';
import type { TitleFormat } from '../../../../platform/database/schema.js';
import { SEARCH_SORTS, type SearchSort } from '../../application/catalog-search.service.js';

export const TITLE_KINDS = ['movie', 'series'] as const;
export const TITLE_FORMATS = ['tv', 'tv_short', 'ova', 'ona', 'special', 'movie', 'short'] as const;
export const TAG_KINDS = ['theme', 'demographic', 'editorial'] as const;
export const OFFER_TYPES = ['flatrate', 'free', 'ads', 'rent', 'buy'] as const;

export class TitleCardDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TITLE_KINDS }) kind: 'movie' | 'series';
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) maturityRatingId: string | null;
  @ApiProperty({ description: 'Disponível gratuitamente (acervo aberto ou serviço com anúncios).' })
  free: boolean;
}

export const RECOMMENDATION_REASONS = [
  'loved',
  'liked',
  'watched',
  'listed',
  'viewed',
  'person',
  'studio',
  'franchise',
  'collection',
] as const;

export class RowReasonDto {
  @ApiProperty() titleId: string;
  @ApiProperty({
    enum: RECOMMENDATION_REASONS,
    description:
      'loved/liked/watched/listed/viewed: por causa de um título do perfil; person/studio/franchise/collection: pelo que têm em comum',
  })
  kind: (typeof RECOMMENDATION_REASONS)[number];
  @ApiProperty({ description: 'Nome do título, pessoa, estúdio, franquia ou coleção' })
  name: string;
}

export class HomeRowDto {
  @ApiProperty() key: string;
  @ApiProperty() title: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) genreId: number | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Título de referência (fileira "Porque você assistiu …")',
  })
  sourceTitle: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: () => HomeRowFilterDto,
    description: 'Filtros da navegação que mostram a fileira inteira.',
  })
  filter?: HomeRowFilterDto | null;
  @ApiProperty({ type: [TitleCardDto] }) items: TitleCardDto[];
  @ApiPropertyOptional({
    type: [RowReasonDto],
    description: 'Por que cada título foi recomendado (fileiras personalizadas).',
  })
  reasons?: RowReasonDto[];
}

export class HomeRowFilterDto {
  @ApiPropertyOptional() providerId?: string;
  @ApiPropertyOptional() originCountry?: string;
  @ApiPropertyOptional() year?: number;
  @ApiPropertyOptional() animeSeason?: string;
  @ApiPropertyOptional() isAnime?: boolean;
  @ApiPropertyOptional({ enum: ['newest', 'popularity'] }) sort?: 'newest' | 'popularity';
  @ApiPropertyOptional() free?: boolean;
}

export class GenreDto {
  @ApiProperty() id: number;
  @ApiProperty() name: string;
}

export class MaturityDto {
  @ApiProperty() id: string;
  @ApiProperty() code: string;
  @ApiProperty() label: string;
}

export class CastDto {
  @ApiProperty() personId: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) character: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) profileUrl: string | null;
}

export class CrewDto {
  @ApiProperty() personId: string;
  @ApiProperty() name: string;
  @ApiProperty() job: string;
  @ApiPropertyOptional({ nullable: true, type: String }) profileUrl: string | null;
}

export class SeasonSummaryDto {
  @ApiProperty() number: number;
  @ApiPropertyOptional({ nullable: true, type: String }) name: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeCount: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) airDate: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
}

export class WatchProviderOfferDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
  @ApiProperty({ enum: OFFER_TYPES, isArray: true }) types: string[];
  @ApiProperty({
    enum: ['available', 'unconfirmed'],
    description: 'unconfirmed: sem verificação na fonte há mais de 14 dias.',
  })
  state: 'available' | 'unconfirmed';
  @ApiProperty({ description: 'Última verificação na fonte.' }) checkedAt: string;
}

export class RemovedOfferDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
  @ApiProperty({ description: 'Quando a fonte deixou de listar o título no serviço.' })
  removedAt: string;
}

export class ArchiveOfferDto {
  @ApiProperty() identifier: string;
  @ApiProperty() url: string;
  @ApiPropertyOptional({ nullable: true, type: String }) title: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) licenseUrl: string | null;
}

export class WatchOptionsDto {
  @ApiProperty() region: string;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Página "onde assistir" do TMDB (dados da JustWatch).',
  })
  link: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Última verificação das ofertas do título na fonte.',
  })
  checkedAt: string | null;
  @ApiProperty({ type: [WatchProviderOfferDto] }) providers: WatchProviderOfferDto[];
  @ApiProperty({ type: [RemovedOfferDto], description: 'Saíram do serviço nos últimos 30 dias.' })
  recentlyRemoved: RemovedOfferDto[];
  @ApiProperty({ type: [ArchiveOfferDto] }) archive: ArchiveOfferDto[];
}

export class ExternalLinkDto {
  @ApiProperty({
    enum: ['tmdb', 'imdb', 'wikidata', 'internet_archive', 'anilist', 'mal', 'kitsu'],
  })
  source: string;
  @ApiProperty() url: string;
}

export class PlaybackResumeDto {
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonNumber: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeNumber: number | null;
  @ApiProperty() positionSeconds: number;
  @ApiProperty() durationSeconds: number;
  @ApiProperty() completed: boolean;
}

export class TitlePlaybackDto {
  @ApiProperty({ description: 'Há vídeo pronto e licença válida para assistir no Open Stream' })
  available: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) licenseKind: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) ccVariant: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) attribution: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) sourceUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: PlaybackResumeDto })
  resume: PlaybackResumeDto | null;
}

export class TitleCollectionRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class TitleFranchiseRefDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() releaseOrder: number;
  @ApiProperty() chronologicalOrder: number;
  @ApiProperty({ description: 'Quantidade de títulos na franquia' }) total: number;
}

export class RelatedTitleDto {
  @ApiProperty({ enum: RELATIONS, description: 'O que o outro título é deste' })
  relation: Relation;
  @ApiProperty({ type: TitleCardDto }) title: TitleCardDto;
}

export class TitleCompanyDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['production', 'animation_studio'] }) role: string;
  @ApiPropertyOptional({ nullable: true, type: String }) originCountry: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
}

export class TitleTagDto {
  @ApiProperty() slug: string;
  @ApiProperty({ enum: TAG_KINDS }) kind: 'theme' | 'demographic' | 'editorial';
  @ApiProperty() name: string;
}

export class TitleVideoDto {
  @ApiProperty({ enum: ['youtube', 'vimeo'] }) site: string;
  @ApiProperty({ description: 'Identificador do vídeo no site' }) key: string;
  @ApiProperty({ enum: ['trailer', 'teaser'] }) type: string;
  @ApiPropertyOptional({ nullable: true, type: String }) name: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) language: string | null;
}

export class TitleAnimeDto {
  @ApiPropertyOptional({
    enum: ['winter', 'spring', 'summer', 'fall'],
    nullable: true,
    type: String,
  })
  season: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonYear: number | null;
  @ApiProperty({ type: [String], description: 'Nomes em romaji, japonês e alternativos (até 5)' })
  alternativeTitles: string[];
  @ApiProperty({ enum: ['anilist'], description: 'Fonte dos dados de anime (atribuição)' })
  source: string;
  @ApiProperty() sourceUrl: string;
}

export class VoicePersonDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) profileUrl: string | null;
}

export class TitleVoiceDto {
  @ApiProperty() character: string;
  @ApiPropertyOptional({ nullable: true, type: String }) characterNative: string | null;
  @ApiProperty({ enum: ['main', 'supporting', 'background'] }) role: string;
  @ApiProperty({ enum: ['ja', 'pt'], description: 'Idioma da voz' }) language: string;
  @ApiProperty({ type: VoicePersonDto }) person: VoicePersonDto;
}

export class TitleDetailDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TITLE_KINDS }) kind: 'movie' | 'series';
  @ApiProperty() isAnime: boolean;
  @ApiPropertyOptional({ enum: TITLE_FORMATS, nullable: true, type: String })
  format: string | null;
  @ApiProperty() title: string;
  @ApiProperty() originalTitle: string;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) tagline: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) year: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) releaseDate: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) endDate: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) runtimeMinutes: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) seriesStatus: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) seasonCount: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) episodeCount: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) voteAverage: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) voteCount: number | null;
  @ApiPropertyOptional({ nullable: true, type: MaturityDto }) maturityRating: MaturityDto | null;
  @ApiProperty({ type: [GenreDto] }) genres: GenreDto[];
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) backdropUrl: string | null;
  @ApiProperty({ type: [CastDto] }) cast: CastDto[];
  @ApiProperty({ type: [CrewDto] }) crew: CrewDto[];
  @ApiProperty({ type: [SeasonSummaryDto] }) seasons: SeasonSummaryDto[];
  @ApiProperty({ type: WatchOptionsDto }) watch: WatchOptionsDto;
  @ApiProperty({ type: [ExternalLinkDto] }) externalLinks: ExternalLinkDto[];
  @ApiProperty({ type: TitlePlaybackDto }) playback: TitlePlaybackDto;
  @ApiPropertyOptional({ nullable: true, type: TitleCollectionRefDto })
  collection: TitleCollectionRefDto | null;
  @ApiProperty({ type: [TitleFranchiseRefDto] }) franchises: TitleFranchiseRefDto[];
  @ApiProperty({ type: [RelatedTitleDto] }) related: RelatedTitleDto[];
  @ApiProperty({ type: [TitleCompanyDto] }) companies: TitleCompanyDto[];
  @ApiProperty({ type: [String], description: 'Países de produção (ISO 3166-1)' })
  productionCountries: string[];
  @ApiProperty({ type: [String], description: 'Países de origem (ISO 3166-1)' })
  originCountries: string[];
  @ApiProperty({ type: [String], description: 'Idiomas falados (ISO 639-1)' })
  spokenLanguages: string[];
  @ApiProperty({ type: [TitleTagDto] }) tags: TitleTagDto[];
  @ApiProperty({ type: [TitleVideoDto] }) videos: TitleVideoDto[];
  @ApiPropertyOptional({ nullable: true, type: TitleAnimeDto, description: 'Dados do AniList' })
  anime: TitleAnimeDto | null;
  @ApiProperty({ type: [TitleVoiceDto] }) voices: TitleVoiceDto[];
}

export class CollectionDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) backdropUrl: string | null;
  @ApiProperty({ type: [TitleCardDto], description: 'Em ordem de lançamento' })
  items: TitleCardDto[];
}

export class FranchiseItemDto extends TitleCardDto {
  @ApiProperty({ description: 'Posição na ordem pedida, entre os títulos visíveis' })
  position: number;
  @ApiProperty() releaseOrder: number;
  @ApiProperty() chronologicalOrder: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) recommendedOrder: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) note: string | null;
}

export class FranchiseDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiProperty({ enum: FRANCHISE_ORDERS }) order: FranchiseOrder;
  @ApiProperty() hasRecommendedOrder: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) backdropUrl: string | null;
  @ApiProperty({ type: [FranchiseItemDto] }) items: FranchiseItemDto[];
}

export class FranchiseQueryDto {
  @ApiPropertyOptional({ enum: FRANCHISE_ORDERS, default: 'release' })
  @IsOptional()
  @IsIn(FRANCHISE_ORDERS)
  order: FranchiseOrder = 'release';
}

export class EpisodeDto {
  @ApiProperty() number: number;
  @ApiPropertyOptional({ nullable: true, type: String }) name: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) airDate: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) runtimeMinutes: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) stillUrl: string | null;
  @ApiProperty({ description: 'Pode ser assistido no Open Stream' }) playable: boolean;
  @ApiPropertyOptional({ nullable: true, type: Number }) progressSeconds: number | null;
  @ApiProperty() completed: boolean;
}

export class SeasonDetailDto {
  @ApiProperty() number: number;
  @ApiPropertyOptional({ nullable: true, type: String }) name: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) overview: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) airDate: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) posterUrl: string | null;
  @ApiProperty({ type: [EpisodeDto] }) episodes: EpisodeDto[];
}

export class PersonCreditDto extends TitleCardDto {
  @ApiPropertyOptional({ nullable: true, type: String }) character: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) job: string | null;
}

export class PersonVoiceCreditDto extends TitleCardDto {
  @ApiProperty() character: string;
  @ApiProperty({ enum: ['ja', 'pt'] }) language: string;
}

export class PersonDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) knownForDepartment: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) profileUrl: string | null;
  @ApiProperty({ type: [PersonCreditDto] }) credits: PersonCreditDto[];
  @ApiProperty({ type: [PersonVoiceCreditDto], description: 'Personagens a que deu voz (animes)' })
  voiceCredits: PersonVoiceCreditDto[];
}

export class WatchProviderDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl: string | null;
}

export class SearchQueryDto {
  @ApiPropertyOptional({
    description: 'Texto (título, elenco, sinopse). Vazio = navegar por filtros.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ enum: TITLE_KINDS })
  @IsOptional()
  @IsIn(TITLE_KINDS)
  kind?: 'movie' | 'series';

  @ApiPropertyOptional({ description: 'true: só animes; false: sem animes.' })
  @IsOptional()
  @Transform(({ value }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : value,
  )
  @IsBoolean()
  isAnime?: boolean;

  @ApiPropertyOptional({ enum: TITLE_FORMATS })
  @IsOptional()
  @IsIn(TITLE_FORMATS)
  format?: TitleFormat;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  genreId?: number;

  @ApiPropertyOptional({ description: 'País de origem (ISO 3166-1, ex.: JP).' })
  @IsOptional()
  @Matches(/^[A-Z]{2}$/)
  originCountry?: string;

  @ApiPropertyOptional({ description: 'Idioma original (ISO 639-1, ex.: ja).' })
  @IsOptional()
  @Matches(/^[a-z]{2,3}$/)
  originalLanguage?: string;

  @ApiPropertyOptional({ description: 'Temporada de anime, ex.: 2024-spring.' })
  @IsOptional()
  @Matches(/^\d{4}-(winter|spring|summer|fall)$/)
  animeSeason?: string;

  @ApiPropertyOptional({
    enum: SEARCH_SORTS,
    description:
      'relevance (padrão; sem texto, igual a popularity), popularity, newest (só lançados) ou oldest.',
  })
  @IsOptional()
  @IsIn(SEARCH_SORTS)
  sort?: SearchSort;

  @ApiPropertyOptional({ description: 'Inclui a contagem por país de origem e idioma original.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  facets?: boolean;

  @ApiPropertyOptional({ description: 'Id do serviço (ex.: tmdb-8, internet-archive).' })
  @IsOptional()
  @Matches(/^[a-z0-9-]{1,40}$/)
  providerId?: string;

  @ApiPropertyOptional({ description: 'Somente títulos gratuitos.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  free?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1870)
  @Max(2100)
  yearFrom?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1870)
  @Max(2100)
  yearTo?: number;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page: number = 1;

  @ApiPropertyOptional({ default: 24, minimum: 1, maximum: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  pageSize: number = 24;
}

export class FacetCountDto {
  @ApiProperty() value: string;
  @ApiProperty() count: number;
}

export class SearchFacetsDto {
  @ApiProperty({ type: [FacetCountDto] }) originCountries: FacetCountDto[];
  @ApiProperty({ type: [FacetCountDto] }) originalLanguages: FacetCountDto[];
  @ApiProperty({ type: [FacetCountDto], description: 'Temporadas de anime, da mais nova.' })
  animeSeasons: FacetCountDto[];
}

export class SearchResultDto {
  @ApiProperty({ type: [TitleCardDto] }) items: TitleCardDto[];
  @ApiPropertyOptional({ type: SearchFacetsDto }) facets?: SearchFacetsDto;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
  @ApiProperty() total: number;
  @ApiProperty() totalPages: number;
}
