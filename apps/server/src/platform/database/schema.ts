import type { ColumnType, Generated, Insertable, Selectable } from 'kysely';

/** Tipos das tabelas. Mantidos manualmente em sincronia com as migrations (revisados no PR). */

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type CreatedAt = ColumnType<Date, never, never>;
type Json = ColumnType<unknown, string, string>;

export type UserStatus = 'active' | 'blocked' | 'deleted';
export type UserTokenPurpose = 'email_verification' | 'password_reset';
export type DevicePlatform =
  'web' | 'android' | 'android_tv' | 'ios' | 'desktop' | 'smart_tv' | 'other';

export interface UsersTable {
  id: Generated<string>;
  email: string;
  email_verified_at: Date | null;
  password_hash: string | null;
  display_name: string;
  locale: Generated<string>;
  status: Generated<UserStatus>;
  blocked_reason: string | null;
  last_login_at: Date | null;
  password_changed_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
}

export interface MaturityRatingsTable {
  id: string;
  system: string;
  code: string;
  min_age: number;
  label: string;
  sort_order: number;
}

export interface ProfilesTable {
  id: Generated<string>;
  user_id: string;
  name: string;
  avatar: Generated<string>;
  is_kids: Generated<boolean>;
  max_maturity_rating_id: string | null;
  preferred_locale: string | null;
  pin_hash: string | null;
  /** Idioma de áudio preferido (ISO 639-1); `null` = idioma original do título. */
  audio_language: string | null;
  subtitle_mode: Generated<SubtitleMode>;
  /** Idioma da legenda; `null` = o idioma do perfil. */
  subtitle_language: string | null;
  autoplay_next: Generated<boolean>;
  /** Consentimento para usar a navegação nas recomendações (ADR 0040); nunca em perfil infantil. */
  browse_signals_enabled: Generated<boolean>;
  browse_signals_consent_at: Date | null;
  /** Marcado quando um sinal muda; o worker recalcula e limpa. */
  recs_stale_at: Date | null;
  recs_computed_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface DevicesTable {
  id: Generated<string>;
  user_id: string;
  name: string;
  platform: DevicePlatform;
  user_agent: string | null;
  last_ip: string | null;
  last_seen_at: Timestamp;
  created_at: CreatedAt;
}

export interface SessionsTable {
  id: Generated<string>;
  user_id: string;
  device_id: string;
  ip: string | null;
  user_agent: string | null;
  created_at: CreatedAt;
  last_used_at: Timestamp;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: string | null;
  active_profile_id: string | null;
}

export interface RefreshTokensTable {
  id: Generated<string>;
  session_id: string;
  token_hash: Buffer;
  expires_at: Date;
  used_at: Date | null;
  created_at: CreatedAt;
}

export interface UserTokensTable {
  id: Generated<string>;
  user_id: string;
  purpose: UserTokenPurpose;
  token_hash: Buffer;
  expires_at: Date;
  used_at: Date | null;
  created_at: CreatedAt;
}

export interface RolesTable {
  id: Generated<string>;
  key: string;
  name: string;
  description: string | null;
  is_system: Generated<boolean>;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface PermissionsTable {
  key: string;
  description: string;
}

export interface RolePermissionsTable {
  role_id: string;
  permission_key: string;
}

export interface UserRolesTable {
  user_id: string;
  role_id: string;
  granted_by: string | null;
  granted_at: Generated<Date>;
}

export interface SystemSettingsTable {
  key: string;
  value: Json;
  description: string | null;
  updated_by: string | null;
  updated_at: Generated<Date>;
}

export interface AuditLogsTable {
  id: Generated<string>;
  occurred_at: Generated<Date>;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  ip: string | null;
  user_agent: string | null;
  request_id: string | null;
  metadata: ColumnType<Record<string, unknown>, string | undefined, string>;
}

export interface OutboxEventsTable {
  id: Generated<string>;
  type: string;
  payload: ColumnType<Record<string, unknown>, string, string>;
  created_at: CreatedAt;
  available_at: Generated<Date>;
  attempts: Generated<number>;
  last_error: string | null;
  processed_at: Date | null;
  failed_at: Date | null;
}

// ---------- Fase 2: fila de tarefas e catálogo ----------

type JsonObject = ColumnType<Record<string, unknown>, string | undefined, string>;
type DateOnly = ColumnType<string, string | null | undefined, string | null>;

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';
export type TitleKind = 'movie' | 'series';
export type TitleStatus = 'published' | 'hidden';
/** Formato da obra (ADR 0035). Séries: tv, tv_short, ova, ona, special; filmes: movie, short, ova, ona, special. */
export type TitleFormat = 'tv' | 'tv_short' | 'ova' | 'ona' | 'special' | 'movie' | 'short';
export type ExternalSource =
  'tmdb' | 'imdb' | 'wikidata' | 'internet_archive' | 'anilist' | 'mal' | 'kitsu';
export type OfferType = 'flatrate' | 'free' | 'ads' | 'rent' | 'buy';
export type CreditKind = 'cast' | 'crew';
export type SyncRunStatus = 'running' | 'succeeded' | 'failed';
export type MatchStatus = 'pending' | 'accepted' | 'rejected' | 'created';

export interface JobsTable {
  id: Generated<string>;
  type: string;
  payload: JsonObject;
  status: Generated<JobStatus>;
  dedupe_key: string | null;
  run_at: Generated<Date>;
  locked_until: Date | null;
  attempts: Generated<number>;
  max_attempts: Generated<number>;
  last_error: string | null;
  created_at: CreatedAt;
  finished_at: Date | null;
}

export interface GenresTable {
  id: number;
  name: string;
}

export interface TitlesTable {
  id: Generated<string>;
  kind: TitleKind;
  status: Generated<TitleStatus>;
  hidden_reason: string | null;
  original_title: string;
  normalized_title: string;
  original_language: string | null;
  release_date: DateOnly | null;
  release_year: number | null;
  end_date: DateOnly | null;
  runtime_minutes: number | null;
  maturity_rating_id: string | null;
  series_status: string | null;
  season_count: number | null;
  episode_count: number | null;
  popularity: Generated<number>;
  vote_average: ColumnType<string | null, number | null | undefined, number | null>;
  vote_count: number | null;
  poster_ref: string | null;
  backdrop_ref: string | null;
  is_anime: Generated<boolean>;
  format: TitleFormat | null;
  collection_id: string | null;
  keywords: Generated<string[]>;
  // Fase 12 (ADR 0037)
  anime_season: AnimeSeason | null;
  anime_season_year: number | null;
  alternative_titles: Generated<string[]>;
  anilist_checked_at: Date | null;
  /** Anime e formato decididos no painel: o AniList não muda mais. */
  attributes_curated: Generated<boolean>;
  /** Tags decididas no painel: o AniList não acrescenta nem tira tags deste título. */
  tags_curated: Generated<boolean>;
  /** Última verificação das ofertas de "onde assistir" (Fase 13). */
  offers_checked_at: Date | null;
  last_synced_at: Date | null;
  wikidata_checked_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface TitleLocalizationsTable {
  title_id: string;
  locale: string;
  title: string;
  normalized_title: string;
  overview: string | null;
  tagline: string | null;
}

export interface TitleExternalIdsTable {
  source: ExternalSource;
  external_id: string;
  title_id: string;
  metadata: JsonObject;
  created_at: CreatedAt;
}

export interface TitleGenresTable {
  title_id: string;
  genre_id: number;
}

export interface SeasonsTable {
  id: Generated<string>;
  title_id: string;
  season_number: number;
  name: string | null;
  overview: string | null;
  air_date: DateOnly | null;
  episode_count: number | null;
  poster_ref: string | null;
}

export interface EpisodesTable {
  id: Generated<string>;
  season_id: string;
  episode_number: number;
  name: string | null;
  overview: string | null;
  air_date: DateOnly | null;
  runtime_minutes: number | null;
  still_ref: string | null;
}

export interface PeopleTable {
  id: Generated<string>;
  tmdb_id: number | null;
  anilist_id: number | null;
  name: string;
  known_for_department: string | null;
  profile_ref: string | null;
  updated_at: Generated<Date>;
}

export interface TitleCreditsTable {
  id: Generated<string>;
  title_id: string;
  person_id: string;
  kind: CreditKind;
  character: string | null;
  job: string | null;
  sort_order: Generated<number>;
}

export interface WatchProvidersTable {
  id: string;
  name: string;
  logo_ref: string | null;
  display_priority: Generated<number>;
  /** Exibição no site (Fase 13): desligado, o provedor some de "onde assistir", filtros e home. */
  enabled: Generated<boolean>;
  /** Ordem decidida no painel: a sincronização com o TMDB não muda mais. */
  priority_curated: Generated<boolean>;
}

export type OfferStatus = 'available' | 'unavailable';

export interface TitleOffersTable {
  title_id: string;
  provider_id: string;
  region: string;
  type: OfferType;
  link: string;
  source: 'tmdb' | 'internet_archive';
  external_ref: Generated<string>;
  updated_at: Generated<Date>;
  // Fase 13 (ADR 0038)
  status: Generated<OfferStatus>;
  /** Última verificação na fonte (a oferta estava como diz `status`). */
  checked_at: Generated<Date>;
  status_changed_at: Generated<Date>;
}

export interface TitleOfferHistoryTable {
  id: Generated<string>;
  title_id: string;
  provider_id: string;
  region: string;
  type: OfferType;
  change: 'added' | 'removed';
  at: Generated<Date>;
}

export interface SyncRunsTable {
  id: Generated<string>;
  kind: string;
  status: Generated<SyncRunStatus>;
  triggered_by: string | null;
  started_at: Generated<Date>;
  finished_at: Date | null;
  stats: JsonObject;
  error: string | null;
}

export interface MatchCandidatesTable {
  id: Generated<string>;
  source: 'internet_archive' | 'anilist';
  external_id: string;
  source_data: ColumnType<Record<string, unknown>, string, string>;
  suggested_title_id: string | null;
  score: number | null;
  status: Generated<MatchStatus>;
  resolved_title_id: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  created_at: CreatedAt;
}

// ---------- Fase 3: licenças, mídia e reprodução ----------

/** `numeric` e `bigint` chegam do driver como texto, para não perder precisão. */
type Numeric = ColumnType<string, number | string, number | string>;
type NumericOrNull = ColumnType<
  string | null,
  number | string | null | undefined,
  number | string | null
>;

export type LicenseKind = 'public_domain' | 'creative_commons' | 'contract' | 'own_production';
export type LicenseStatus =
  'draft' | 'in_review' | 'approved' | 'suspended' | 'rejected' | 'revoked';
export type CcVariant = 'cc0' | 'by' | 'by-sa' | 'by-nd' | 'by-nc' | 'by-nc-sa' | 'by-nc-nd';
export type MediaStatus = 'uploading' | 'queued' | 'processing' | 'ready' | 'failed' | 'archived';
export type MediaSource = 'upload' | 'internet_archive';
export type PlaybackEndReason = 'stopped' | 'expired' | 'license_revoked' | 'replaced' | 'account';

export interface LicensesTable {
  id: Generated<string>;
  title_id: string;
  kind: LicenseKind;
  cc_variant: CcVariant | null;
  licensor: string;
  territories: string[];
  valid_from: DateOnly;
  valid_until: DateOnly | null;
  allows_streaming: Generated<boolean>;
  attribution: string | null;
  source_url: string | null;
  notes: string | null;
  status: Generated<LicenseStatus>;
  created_by: string | null;
  submitted_by: string | null;
  submitted_at: Date | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  review_note: string | null;
  revoked_by: string | null;
  revoked_at: Date | null;
  revoke_reason: string | null;
  allows_hosting: Generated<boolean>;
  allows_redistribution: Generated<boolean>;
  allows_public_performance: Generated<boolean>;
  allows_commercial_use: Generated<boolean>;
  excluded_territories: Generated<string[]>;
  restrictions: string | null;
  review_due_on: DateOnly | null;
  suspended_by: string | null;
  suspended_at: Date | null;
  suspend_reason: string | null;
  documents_purged_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface LicenseDocumentsTable {
  id: Generated<string>;
  license_id: string;
  storage_key: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  sha256: Buffer;
  uploaded_by: string | null;
  created_at: CreatedAt;
}

export interface MediaRendition {
  height: number;
  width: number;
  videoBitrate: number;
}

export interface MediaAssetsTable {
  id: Generated<string>;
  title_id: string;
  season_number: number | null;
  episode_number: number | null;
  status: Generated<MediaStatus>;
  source: MediaSource;
  source_ref: string | null;
  original_filename: string | null;
  size_bytes: NumericOrNull;
  sha256: Buffer | null;
  master_key: string;
  upload_id: string | null;
  duration_seconds: NumericOrNull;
  width: number | null;
  height: number | null;
  has_audio: boolean | null;
  renditions: ColumnType<MediaRendition[], string | undefined, string>;
  package_prefix: string | null;
  poster_key: string | null;
  progress: Generated<number>;
  error: string | null;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
  ready_at: Date | null;
  /** Quando foi substituído por outro vídeo (status `archived`). */
  archived_at: Date | null;
  /** Quando os arquivos do vídeo arquivado foram apagados do armazenamento. */
  files_removed_at: Date | null;
}

export interface MediaUploadPartsTable {
  asset_id: string;
  part_number: number;
  etag: string;
  size_bytes: number;
}

export type SubtitleMode = 'off' | 'auto' | 'always';
export type BrowseSignalKind = 'view' | 'trailer' | 'search_click';
export type RecommendationReason =
  | 'loved'
  | 'liked'
  | 'watched'
  | 'listed'
  | 'viewed'
  | 'person'
  | 'studio'
  | 'franchise'
  | 'collection';

export interface ProfileBrowseSignalsTable {
  profile_id: string;
  title_id: string;
  kind: BrowseSignalKind;
  day: ColumnType<string, string | undefined, string>;
  count: Generated<number>;
  last_at: Generated<Date>;
}

export interface ProfileNotInterestedTable {
  profile_id: string;
  title_id: string;
  created_at: CreatedAt;
}

export interface ProfileRecommendationsTable {
  profile_id: string;
  title_id: string;
  rank: number;
  score: number;
  is_new: Generated<boolean>;
  reason_kind: RecommendationReason | null;
  reason_ref: string | null;
  computed_at: Generated<Date>;
}

export interface RecommendationExclusionsTable {
  title_id: string;
  reason: string | null;
  created_by: string | null;
  created_at: CreatedAt;
}
export type MediaMarkerKind = 'intro' | 'recap' | 'credits';

/** Faixas de áudio do vídeo empacotado, na ordem em que estão no manifesto (ADR 0039). */
export interface MediaAudioTracksTable {
  id: Generated<string>;
  media_asset_id: string;
  position: number;
  /** ISO 639-1/2 ou `und` (o arquivo não informou). */
  language: string;
  label: string | null;
  channels: number | null;
  is_default: Generated<boolean>;
  updated_at: Generated<Date>;
}

export interface MediaMarkersTable {
  media_asset_id: string;
  kind: MediaMarkerKind;
  start_seconds: Numeric;
  end_seconds: Numeric;
  updated_by: string | null;
  updated_at: Generated<Date>;
}

export interface TextTracksTable {
  id: Generated<string>;
  media_asset_id: string;
  language: string;
  label: string;
  storage_key: string;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface PlaybackSessionsTable {
  id: Generated<string>;
  user_id: string;
  profile_id: string;
  auth_session_id: string | null;
  media_asset_id: string;
  license_id: string;
  title_id: string;
  season_number: number | null;
  episode_number: number | null;
  started_at: Generated<Date>;
  last_heartbeat_at: Generated<Date>;
  ended_at: Date | null;
  end_reason: PlaybackEndReason | null;
  /** Qualidade informada pelo player nos batimentos (ADR 0025). */
  startup_ms: number | null;
  rebuffer_count: Generated<number>;
  rebuffer_ms: Generated<number>;
  bitrate_kbps: number | null;
  height: number | null;
  error_code: string | null;
  /** Fileira da home de onde a reprodução começou (só para totais agregados; ADR 0040). */
  origin: string | null;
}

export interface PlaybackProgressTable {
  id: Generated<string>;
  profile_id: string;
  title_id: string;
  season_number: number | null;
  episode_number: number | null;
  position_seconds: Numeric;
  duration_seconds: Numeric;
  completed: Generated<boolean>;
  updated_at: Generated<Date>;
  /** Tirado de "Continuar assistindo"; volta ao assistir de novo. */
  dismissed_at: Date | null;
}

export interface ProfileListItemsTable {
  profile_id: string;
  title_id: string;
  added_at: Generated<Date>;
}

export interface TitleRatingsTable {
  profile_id: string;
  title_id: string;
  /** 2 = amei, 1 = gostei, -1 = não gostei. */
  rating: number;
  updated_at: Generated<Date>;
}

export interface SearchHistoryTable {
  id: Generated<string>;
  profile_id: string;
  query: string;
  normalized: string;
  searched_at: Generated<Date>;
}

export type DemoEntityType = 'user' | 'title';

/** Marca dos dados criados por `demo:seed` (ADR 0033). */
export interface DemoRecordsTable {
  entity_type: DemoEntityType;
  entity_id: string;
  created_at: CreatedAt;
}

// ---------- Fase 11: catálogo ampliado ----------

export type CompanyRole = 'production' | 'animation_studio';
export type CountryRole = 'production' | 'origin';
export type TagKind = 'theme' | 'demographic' | 'editorial';
export type CurationSource = 'admin' | 'anilist';
export type VideoSite = 'youtube' | 'vimeo';
export type VideoType = 'trailer' | 'teaser';
/** Direções gravadas: a linha (A, B, r) diz "B é r de A" (ADR 0035). */
export type StoredRelation =
  'sequel' | 'spin_off' | 'side_story' | 'summary' | 'alternative_version';

export interface CollectionsTable {
  id: Generated<string>;
  tmdb_id: number | null;
  poster_ref: string | null;
  backdrop_ref: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface CollectionLocalizationsTable {
  collection_id: string;
  locale: string;
  name: string;
  overview: string | null;
}

export interface CompaniesTable {
  id: Generated<string>;
  tmdb_id: number | null;
  anilist_id: number | null;
  name: string;
  logo_ref: string | null;
  origin_country: string | null;
  updated_at: Generated<Date>;
}

export interface TitleCompaniesTable {
  title_id: string;
  company_id: string;
  role: CompanyRole;
  sort_order: Generated<number>;
}

export interface TitleCountriesTable {
  title_id: string;
  country: string;
  role: CountryRole;
}

export interface TitleLanguagesTable {
  title_id: string;
  language: string;
}

export interface TagsTable {
  id: Generated<string>;
  slug: string;
  kind: TagKind;
  created_at: CreatedAt;
}

export interface TagLocalizationsTable {
  tag_id: string;
  locale: string;
  name: string;
}

export interface TitleTagsTable {
  title_id: string;
  tag_id: string;
  source: CurationSource;
  created_at: CreatedAt;
}

export interface TitleVideosTable {
  id: Generated<string>;
  title_id: string;
  site: VideoSite;
  video_key: string;
  type: VideoType;
  name: string | null;
  language: string | null;
  published_at: Date | null;
  sort_order: Generated<number>;
}

export interface TitleRelationsTable {
  from_title_id: string;
  to_title_id: string;
  relation: StoredRelation;
  source: CurationSource;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface FranchisesTable {
  id: Generated<string>;
  slug: string;
  name: string;
  overview: string | null;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface FranchiseTitlesTable {
  franchise_id: string;
  title_id: string;
  release_order: number;
  chronological_order: number;
  recommended_order: number | null;
  note: string | null;
}

// ---------- Fase 12: animes com o AniList (ADR 0037) ----------

export type AnimeSeason = 'winter' | 'spring' | 'summer' | 'fall';
export type AnilistFormat = 'TV' | 'TV_SHORT' | 'MOVIE' | 'SPECIAL' | 'OVA' | 'ONA' | 'MUSIC';
export type AnilistStatus = 'FINISHED' | 'RELEASING' | 'NOT_YET_RELEASED' | 'CANCELLED' | 'HIATUS';
export type AnilistRelation =
  | 'SEQUEL'
  | 'PREQUEL'
  | 'SIDE_STORY'
  | 'PARENT'
  | 'SPIN_OFF'
  | 'SUMMARY'
  | 'ALTERNATIVE'
  | 'COMPILATION';
/** Como a obra foi ligada ao título, da mais forte para a mais fraca. */
export type AnimeLinkMethod = 'admin' | 'wikidata' | 'search' | 'sequel';
export type VoiceLanguage = 'ja' | 'pt';
export type CharacterRole = 'main' | 'supporting' | 'background';

export interface AnimeMediaTable {
  anilist_id: number;
  title_id: string;
  season_number: number | null;
  is_main: Generated<boolean>;
  mal_id: number | null;
  format: AnilistFormat;
  status: AnilistStatus | null;
  season: AnimeSeason | null;
  season_year: number | null;
  start_date: DateOnly | null;
  episodes: number | null;
  title_romaji: string | null;
  title_english: string | null;
  title_native: string | null;
  link_method: AnimeLinkMethod;
  score: number | null;
  linked_by: string | null;
  linked_at: Generated<Date>;
  fetched_at: Date | null;
}

export interface AnimeMediaRelationsTable {
  anilist_id: number;
  related_anilist_id: number;
  relation: AnilistRelation;
  related_format: AnilistFormat;
  related_title: string;
  related_year: number | null;
}

export interface TitleVoiceCreditsTable {
  id: Generated<string>;
  title_id: string;
  person_id: string;
  language: VoiceLanguage;
  character_name: string;
  character_native: string | null;
  character_role: CharacterRole;
  sort_order: Generated<number>;
}

export interface TitleRelationDismissalsTable {
  title_a: string;
  title_b: string;
  dismissed_by: string | null;
  created_at: CreatedAt;
}

export interface Database {
  users: UsersTable;
  maturity_ratings: MaturityRatingsTable;
  profiles: ProfilesTable;
  media_audio_tracks: MediaAudioTracksTable;
  media_markers: MediaMarkersTable;
  devices: DevicesTable;
  sessions: SessionsTable;
  refresh_tokens: RefreshTokensTable;
  user_tokens: UserTokensTable;
  roles: RolesTable;
  permissions: PermissionsTable;
  role_permissions: RolePermissionsTable;
  user_roles: UserRolesTable;
  system_settings: SystemSettingsTable;
  audit_logs: AuditLogsTable;
  outbox_events: OutboxEventsTable;
  jobs: JobsTable;
  genres: GenresTable;
  titles: TitlesTable;
  title_localizations: TitleLocalizationsTable;
  title_external_ids: TitleExternalIdsTable;
  title_genres: TitleGenresTable;
  seasons: SeasonsTable;
  episodes: EpisodesTable;
  people: PeopleTable;
  title_credits: TitleCreditsTable;
  watch_providers: WatchProvidersTable;
  title_offers: TitleOffersTable;
  title_offer_history: TitleOfferHistoryTable;
  sync_runs: SyncRunsTable;
  match_candidates: MatchCandidatesTable;
  licenses: LicensesTable;
  license_documents: LicenseDocumentsTable;
  media_assets: MediaAssetsTable;
  media_upload_parts: MediaUploadPartsTable;
  text_tracks: TextTracksTable;
  playback_sessions: PlaybackSessionsTable;
  playback_progress: PlaybackProgressTable;
  profile_list_items: ProfileListItemsTable;
  moderation_reports: ModerationReportsTable;
  moderation_events: ModerationEventsTable;
  playback_daily_stats: PlaybackDailyStatsTable;
  daily_activity: DailyActivityTable;
  title_ratings: TitleRatingsTable;
  profile_browse_signals: ProfileBrowseSignalsTable;
  profile_not_interested: ProfileNotInterestedTable;
  profile_recommendations: ProfileRecommendationsTable;
  recommendation_exclusions: RecommendationExclusionsTable;
  search_history: SearchHistoryTable;
  demo_records: DemoRecordsTable;
  collections: CollectionsTable;
  collection_localizations: CollectionLocalizationsTable;
  companies: CompaniesTable;
  title_companies: TitleCompaniesTable;
  title_countries: TitleCountriesTable;
  title_languages: TitleLanguagesTable;
  tags: TagsTable;
  tag_localizations: TagLocalizationsTable;
  title_tags: TitleTagsTable;
  title_videos: TitleVideosTable;
  title_relations: TitleRelationsTable;
  franchises: FranchisesTable;
  franchise_titles: FranchiseTitlesTable;
  anime_media: AnimeMediaTable;
  anime_media_relations: AnimeMediaRelationsTable;
  title_voice_credits: TitleVoiceCreditsTable;
  title_relation_dismissals: TitleRelationDismissalsTable;
}

export type User = Selectable<UsersTable>;
export type Profile = Selectable<ProfilesTable>;
export type Session = Selectable<SessionsTable>;
export type NewAuditLog = Insertable<AuditLogsTable>;
export type Title = Selectable<TitlesTable>;
export type Job = Selectable<JobsTable>;
export type License = Selectable<LicensesTable>;
export type MediaAsset = Selectable<MediaAssetsTable>;
export type PlaybackSession = Selectable<PlaybackSessionsTable>;

// ---------- Fase 6: administração ----------

export type ModerationKind = 'report' | 'takedown';
export type ModerationReason = 'copyright' | 'inappropriate' | 'wrong_rating' | 'broken' | 'other';
export type ModerationStatus = 'unconfirmed' | 'open' | 'in_review' | 'upheld' | 'dismissed';
export type ModerationAction = 'title_hidden' | 'license_suspended';
export type ModerationEventKind =
  'created' | 'confirmed' | 'note' | 'assigned' | 'status' | 'action' | 'action_lifted';

export interface ModerationReportsTable {
  id: Generated<string>;
  kind: ModerationKind;
  reason: ModerationReason;
  status: ModerationStatus;
  title_id: string;
  details: string | null;
  reporter_user_id: string | null;
  claimant_name: string | null;
  claimant_email: string | null;
  claimant_organization: string | null;
  work_description: string | null;
  evidence_url: string | null;
  confirm_token_hash: Buffer | null;
  confirmed_at: Date | null;
  due_at: Date | null;
  assigned_to: string | null;
  action: ModerationAction | null;
  action_license_id: string | null;
  interim: Generated<boolean>;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface ModerationEventsTable {
  id: Generated<string>;
  report_id: string;
  actor_id: string | null;
  kind: ModerationEventKind;
  body: string | null;
  created_at: CreatedAt;
}

export interface PlaybackDailyStatsTable {
  day: DateOnly;
  subject_kind: 'title';
  subject_id: string;
  plays: number;
  profiles: number;
  watch_seconds: string;
  avg_startup_ms: number | null;
  rebuffer_plays: number;
  error_plays: number;
}

export interface DailyActivityTable {
  day: DateOnly;
  new_users: number;
  active_users: number;
  active_profiles: number;
  plays: number;
  watch_seconds: string;
}
