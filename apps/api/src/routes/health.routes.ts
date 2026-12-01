import { Router } from 'express';
import { prisma } from '../config/prisma';

export const healthRouter = Router();

/**
 * Frontend gọi khi load để "đánh thức" Render (cold start) và Neon (auto-suspend).
 * Luôn trả 200 nếu API sống; trường `db` cho biết DB có phản hồi hay chưa.
 */
healthRouter.get('/', async (_req, res) => {
  let db: 'up' | 'down' = 'up';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = 'down';
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok', db, uptime: Math.round(process.uptime()) });
});
