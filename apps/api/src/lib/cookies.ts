import type { CookieOptions, Response } from 'express';
import { isProd } from '../config/env';
import { REFRESH_TTL_SECONDS } from './tokens';

export const REFRESH_COOKIE = 'refresh_token';
export const OAUTH_STATE_COOKIE = 'oauth_state';

// First-Party cookie nhờ Vercel rewrite /api/* => cùng origin với frontend.
// SameSite=Lax: cookie vẫn được gửi khi Google redirect về (top-level GET) nhưng bị chặn ở POST cross-site (chống CSRF).
const REFRESH_BASE: CookieOptions = { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/api/auth' };
const STATE_BASE: CookieOptions = { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/api/auth/google' };

export const setRefreshCookie = (res: Response, token: string) =>
  res.cookie(REFRESH_COOKIE, token, { ...REFRESH_BASE, maxAge: REFRESH_TTL_SECONDS * 1000 });

export const clearRefreshCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, REFRESH_BASE);

export const setOAuthStateCookie = (res: Response, state: string) =>
  res.cookie(OAUTH_STATE_COOKIE, state, { ...STATE_BASE, maxAge: 10 * 60 * 1000 });

export const clearOAuthStateCookie = (res: Response) => res.clearCookie(OAUTH_STATE_COOKIE, STATE_BASE);
