import { PrismaClient } from '@prisma/client';
import { env } from './env';

// Cache vào globalThis để `tsx watch` không tạo nhiều connection pool khi reload.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({ log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'] });

if (env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
