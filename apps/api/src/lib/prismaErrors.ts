import { Prisma } from '@prisma/client';

/** P2002 = vi phạm unique constraint / unique index (kể cả partial index viết tay). */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}
