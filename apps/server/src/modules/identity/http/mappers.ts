import type { SessionDto } from './dto/me.dto.js';
import type { AdminUserDetailDto, AdminUserSummaryDto } from './dto/admin.dto.js';

interface SessionRow {
  id: string;
  created_at: Date;
  last_used_at: Date;
  expires_at: Date;
  ip: string | null;
  user_agent: string | null;
  device_id: string;
  device_name: string;
  device_platform: string;
}

export function toSessionDto(row: SessionRow, currentSessionId?: string): SessionDto {
  return {
    id: row.id,
    current: row.id === currentSessionId,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    ip: row.ip,
    userAgent: row.user_agent,
    deviceId: row.device_id,
    deviceName: row.device_name,
    devicePlatform: row.device_platform,
  };
}

interface UserSummaryRow {
  id: string;
  email: string;
  display_name: string;
  status: string;
  email_verified_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  roles: string[];
}

export function toAdminUserSummary(row: UserSummaryRow): AdminUserSummaryDto {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    status: row.status,
    emailVerified: row.email_verified_at !== null,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    roles: row.roles,
  };
}

export function toAdminUserDetail(
  row: UserSummaryRow & {
    locale: string;
    blocked_reason: string | null;
    password_changed_at: Date | null;
    deleted_at: Date | null;
    permissions: string[];
    sessions: SessionRow[];
    profiles: { id: string; name: string; is_kids: boolean; created_at: Date }[];
  },
): AdminUserDetailDto {
  return {
    ...toAdminUserSummary(row),
    locale: row.locale,
    blockedReason: row.blocked_reason,
    passwordChangedAt: row.password_changed_at,
    deletedAt: row.deleted_at,
    permissions: row.permissions,
    sessions: row.sessions.map((s) => toSessionDto(s)),
    profiles: row.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      isKids: p.is_kids,
      createdAt: p.created_at,
    })),
  };
}
