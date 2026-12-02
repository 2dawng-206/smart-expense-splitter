import type { Prisma } from '@prisma/client';

/** Client dùng được cả trong transaction lẫn ngoài (PrismaClient gán được cho kiểu này). */
export type Db = Prisma.TransactionClient;
