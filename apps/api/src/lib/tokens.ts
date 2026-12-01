import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from './errors';

export const ACCESS_TTL_SECONDS = 15 * 60; // 15 phút
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 ngày

type TokenType = 'access' | 'refresh';

export function signAccessToken(userId: string): string {
  return jwt.sign({ typ: 'access' satisfies TokenType }, env.ACCESS_TOKEN_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: ACCESS_TTL_SECONDS,
  });
}

export function signRefreshToken(userId: string): string {
  return jwt.sign({ typ: 'refresh' satisfies TokenType }, env.REFRESH_TOKEN_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: REFRESH_TTL_SECONDS,
    jwtid: randomUUID(),
  });
}

function verifyAndGetUserId(token: string, secret: string, expected: TokenType): string {
  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Token không hợp lệ hoặc đã hết hạn');
  }
  // Chặn dùng nhầm loại token (vd: đem refresh token đi gọi API)
  if (typeof payload === 'string' || payload.typ !== expected || !payload.sub) {
    throw new AppError(401, 'UNAUTHORIZED', 'Token không hợp lệ');
  }
  return payload.sub;
}

export const verifyAccessToken = (token: string) =>
  verifyAndGetUserId(token, env.ACCESS_TOKEN_SECRET, 'access');

export const verifyRefreshToken = (token: string) =>
  verifyAndGetUserId(token, env.REFRESH_TOKEN_SECRET, 'refresh');

/** DB chỉ lưu SHA-256 của refresh token: lộ DB cũng không dùng lại được token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** So sánh chuỗi thời gian hằng số (chống timing attack). */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
