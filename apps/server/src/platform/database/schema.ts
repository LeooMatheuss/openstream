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
}

export type User = Selectable<UsersTable>;
export type Profile = Selectable<ProfilesTable>;
export type Session = Selectable<SessionsTable>;
export type NewAuditLog = Insertable<AuditLogsTable>;
