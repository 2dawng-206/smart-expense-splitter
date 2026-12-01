import type { Request, Response } from 'express';
import { env } from '../config/env';
import {
  OAUTH_STATE_COOKIE,
  REFRESH_COOKIE,
  clearOAuthStateCookie,
  clearRefreshCookie,
  setOAuthStateCookie,
  setRefreshCookie,
} from '../lib/cookies';
import { AppError } from '../lib/errors';
import { safeEqual } from '../lib/tokens';
import { googleCallbackQuerySchema } from '../schemas/auth.schema';
import { authService } from '../services/auth.service';

const readCookie = (req: Request, name: string): string | undefined => {
  const v = req.cookies?.[name];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
};

/** GET /api/auth/google — bước 1: chuyển hướng sang Google. */
export function googleLogin(_req: Request, res: Response): void {
  const { url, state } = authService.createGoogleLoginRedirect();
  setOAuthStateCookie(res, state);
  res.redirect(url);
}

/** GET /api/auth/google/callback — bước 2: Google gọi về. */
export async function googleCallback(req: Request, res: Response): Promise<void> {
  const query = googleCallbackQuerySchema.parse(req.query);
  const expectedState = readCookie(req, OAUTH_STATE_COOKIE);
  clearOAuthStateCookie(res); // state chỉ dùng 1 lần

  if (query.error) {
    res.redirect(`${env.FRONTEND_URL}/login?error=oauth_denied`);
    return;
  }
  // Chống CSRF đăng nhập: state trên URL phải khớp state trong cookie do chính trình duyệt này nhận ở bước 1
  if (!query.code || !query.state || !expectedState || !safeEqual(expectedState, query.state)) {
    throw new AppError(400, 'INVALID_OAUTH_STATE', 'Phiên đăng nhập Google không hợp lệ, hãy thử lại');
  }

  const { refreshToken } = await authService.loginWithGoogleCode(query.code);
  setRefreshCookie(res, refreshToken);
  res.redirect(`${env.FRONTEND_URL}/`); // frontend tự gọi POST /api/auth/refresh để lấy access token
}

/** POST /api/auth/refresh — trả access token (giữ trong bộ nhớ ở client, không lưu localStorage). */
export async function refresh(req: Request, res: Response): Promise<void> {
  const token = readCookie(req, REFRESH_COOKIE);
  if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Chưa đăng nhập');
  try {
    const result = await authService.refresh(token);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    if (err instanceof AppError && err.status === 401) clearRefreshCookie(res);
    throw err;
  }
}

/** POST /api/auth/logout */
export async function logout(req: Request, res: Response): Promise<void> {
  await authService.logout(readCookie(req, REFRESH_COOKIE));
  clearRefreshCookie(res);
  res.status(204).end();
}

/** GET /api/auth/me (cần access token) */
export async function me(req: Request, res: Response): Promise<void> {
  const user = await authService.getMe(req.auth!.userId);
  res.json({ user });
}
