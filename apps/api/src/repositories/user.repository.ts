import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { Db } from '../lib/db';

// Chỉ select các cột an toàn để trả ra ngoài — KHÔNG bao giờ gồm refreshTokenHash.
const publicUserSelect = {
  id: true,
  email: true,
  fullName: true,
  avatarUrl: true,
  bankCode: true,
  bankAccountNumber: true,
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

export const userRepository = {
  findPublicById(id: string): Promise<PublicUser | null> {
    return prisma.user.findUnique({ where: { id }, select: publicUserSelect });
  },

  /** Dùng cho /refresh: lấy user + hash trong 1 query. */
  findForRefresh(id: string): Promise<(PublicUser & { refreshTokenHash: string | null }) | null> {
    return prisma.user.findUnique({
      where: { id },
      select: { ...publicUserSelect, refreshTokenHash: true },
    });
  },

  /** Email là UNIQUE. User đã tồn tại thì giữ nguyên hồ sơ (người dùng có thể tự sửa sau này). */
  upsertByEmail(data: { email: string; fullName: string; avatarUrl: string | null }): Promise<PublicUser> {
    return prisma.user.upsert({
      where: { email: data.email },
      create: data,
      update: {},
      select: publicUserSelect,
    });
  },

  /** Thông tin nhận tiền của một user (null nếu chưa điền đủ). */
  async findBank(db: Db, id: string): Promise<{ fullName: string; bankCode: string; bankAccountNumber: string } | null> {
    const u = await db.user.findUnique({ where: { id }, select: { fullName: true, bankCode: true, bankAccountNumber: true } });
    return u?.bankCode && u.bankAccountNumber ? { fullName: u.fullName, bankCode: u.bankCode, bankAccountNumber: u.bankAccountNumber } : null;
  },

  updateBank(id: string, data: { bankCode: string; bankAccountNumber: string }): Promise<PublicUser> {
    return prisma.user.update({ where: { id }, data, select: publicUserSelect });
  },

  async setRefreshTokenHash(id: string, hash: string | null): Promise<void> {
    await prisma.user.update({ where: { id }, data: { refreshTokenHash: hash } });
  },
};
