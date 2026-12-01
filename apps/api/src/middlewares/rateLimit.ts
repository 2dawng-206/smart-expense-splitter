import rateLimit from 'express-rate-limit';

const message = (text: string) => ({ error: { code: 'RATE_LIMITED', message: text } });

/** Giới hạn chung toàn API. */
export const globalLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Quá nhiều yêu cầu, vui lòng thử lại sau'),
});

/** Chặt hơn cho nhóm /api/auth (chống dò/brute-force). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Quá nhiều yêu cầu đăng nhập, vui lòng thử lại sau'),
});
