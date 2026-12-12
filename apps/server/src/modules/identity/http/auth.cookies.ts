import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../../../platform/config/config.js';
import type { IssuedTokens } from '../application/session.service.js';
import {
  COOKIE_ACCESS,
  COOKIE_REFRESH,
  COOKIE_SESSION_HINT,
  REFRESH_COOKIE_PATH,
} from '../identity.constants.js';

export const COOKIE_DEVICE = 'os_did';
const DEVICE_COOKIE_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;

function base(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    domain: config.COOKIE_DOMAIN,
  };
}

export function setAuthCookies(res: Response, tokens: IssuedTokens, config: AppConfig): void {
  const opts = base(config);
  const refreshMs = tokens.refreshTokenExpiresIn * 1000;
  res.cookie(COOKIE_ACCESS, tokens.accessToken, {
    ...opts,
    path: '/',
    maxAge: tokens.accessTokenExpiresIn * 1000,
  });
  res.cookie(COOKIE_REFRESH, tokens.refreshToken, {
    ...opts,
    path: REFRESH_COOKIE_PATH,
    maxAge: refreshMs,
  });
  res.cookie(COOKIE_SESSION_HINT, '1', { ...opts, path: '/', maxAge: refreshMs });
  res.cookie(COOKIE_DEVICE, tokens.deviceId, {
    ...opts,
    path: REFRESH_COOKIE_PATH,
    maxAge: DEVICE_COOKIE_MAX_AGE_MS,
  });
}

export function clearAuthCookies(res: Response, config: AppConfig): void {
  const opts = base(config);
  res.clearCookie(COOKIE_ACCESS, { ...opts, path: '/' });
  res.clearCookie(COOKIE_REFRESH, { ...opts, path: REFRESH_COOKIE_PATH });
  res.clearCookie(COOKIE_SESSION_HINT, { ...opts, path: '/' });
}
