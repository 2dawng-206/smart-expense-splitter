import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';
import { verifyAccessToken } from '../lib/tokens';

/** Yêu cầu header `Authorization: Bearer <accessToken>`; gắn req.auth.userId. */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Thiếu access token');
  }
  req.auth = { userId: verifyAccessToken(header.slice(7)) };
  next();
}
