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
export type ExternalSource = 'tmdb' | 'imdb' | 'wikidata' | 'internet_archive';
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
}

export interface TitleOffersTable {
  title_id: string;
  provider_id: string;
  region: string;
  type: OfferType;
  link: string;
  source: 'tmdb' | 'internet_archive';
  external_ref: Generated<string>;
  updated_at: Generated<Date>;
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
  source: 'internet_archive';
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
  /** Título **ou** canal (exatamente um). */
  title_id: string | null;
  channel_id: string | null;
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
  /** Vídeo e título **ou** canal ao vivo. */
  media_asset_id: string | null;
  license_id: string;
  title_id: string | null;
  channel_id: string | null;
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
  /** 1 = gostei, -1 = não gostei. */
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

export type LiveChannelStatus = 'draft' | 'published' | 'suspended';
export type LiveSourceKind = 'push' | 'pull';
export type LiveHealth = 'unknown' | 'online' | 'unstable' | 'offline';

export interface LiveChannelsTable {
  id: Generated<string>;
  name: string;
  description: string | null;
  logo_key: string | null;
  category: string;
  country: string;
  language: string;
  maturity_rating_id: string | null;
  status: Generated<LiveChannelStatus>;
  source_kind: LiveSourceKind;
  source_url: string | null;
  stream_key_hash: Buffer | null;
  stream_key_rotated_at: Date | null;
  epg_url: string | null;
  epg_channel_id: string | null;
  epg_synced_at: Date | null;
  epg_error: string | null;
  health: Generated<LiveHealth>;
  health_checked_at: Date | null;
  health_changed_at: Date | null;
  video_codec: string | null;
  width: number | null;
  height: number | null;
  bitrate_kbps: number | null;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Generated<Date>;
}

export interface LiveHealthChecksTable {
  id: Generated<string>;
  channel_id: string;
  checked_at: Generated<Date>;
  health: LiveHealth;
  bitrate_kbps: number | null;
  width: number | null;
  height: number | null;
  detail: string | null;
}

export interface ChannelProgramsTable {
  id: Generated<string>;
  channel_id: string;
  starts_at: Date;
  ends_at: Date;
  title: string;
  subtitle: string | null;
  description: string | null;
  category: string | null;
  rating: string | null;
}

export interface ProfileFavoriteChannelsTable {
  profile_id: string;
  channel_id: string;
  added_at: Generated<Date>;
}

export type DemoEntityType = 'user' | 'title' | 'channel';

/** Marca dos dados criados por `demo:seed` (ADR 0033). */
export interface DemoRecordsTable {
  entity_type: DemoEntityType;
  entity_id: string;
  created_at: CreatedAt;
}

export interface Database {
  users: UsersTable;
  maturity_ratings: MaturityRatingsTable;
  profiles: ProfilesTable;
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
  live_channels: LiveChannelsTable;
  live_health_checks: LiveHealthChecksTable;
  channel_programs: ChannelProgramsTable;
  profile_favorite_channels: ProfileFavoriteChannelsTable;
  moderation_reports: ModerationReportsTable;
  moderation_events: ModerationEventsTable;
  playback_daily_stats: PlaybackDailyStatsTable;
  daily_activity: DailyActivityTable;
  title_ratings: TitleRatingsTable;
  search_history: SearchHistoryTable;
  demo_records: DemoRecordsTable;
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
export type ModerationAction = 'title_hidden' | 'channel_suspended' | 'license_suspended';
export type ModerationEventKind =
  'created' | 'confirmed' | 'note' | 'assigned' | 'status' | 'action' | 'action_lifted';

export interface ModerationReportsTable {
  id: Generated<string>;
  kind: ModerationKind;
  reason: ModerationReason;
  status: ModerationStatus;
  title_id: string | null;
  channel_id: string | null;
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
  subject_kind: 'title' | 'channel';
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
