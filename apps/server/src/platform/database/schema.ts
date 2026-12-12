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
}

export type User = Selectable<UsersTable>;
export type Profile = Selectable<ProfilesTable>;
export type Session = Selectable<SessionsTable>;
export type NewAuditLog = Insertable<AuditLogsTable>;
export type Title = Selectable<TitlesTable>;
export type Job = Selectable<JobsTable>;
