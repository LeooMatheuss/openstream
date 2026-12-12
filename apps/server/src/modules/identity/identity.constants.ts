export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
/** Vida máxima de uma sessão, mesmo com renovações contínuas. */
export const SESSION_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
export const EMAIL_VERIFICATION_TTL_SECONDS = 24 * 60 * 60;
export const PASSWORD_RESET_TTL_SECONDS = 60 * 60;

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_WINDOW_SECONDS = 15 * 60;

export const COOKIE_ACCESS = 'os_at';
export const COOKIE_REFRESH = 'os_rt';
/** Indica ao frontend que existe uma sessão (sem conter credenciais). */
export const COOKIE_SESSION_HINT = 'os_auth';
export const REFRESH_COOKIE_PATH = '/v1/auth';

export const DEFAULT_ROLE_KEY = 'viewer';
export const ADMIN_ROLE_KEY = 'admin';
