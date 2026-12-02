import type { GroupStatus } from '@prisma/client';
import type { Db } from '../lib/db';

export const groupRepository = {
  create(db: Db, data: { name: string; inviteCode: string; inviteExpiresAt: Date; createdByUserId: string }) {
    return db.group.create({ data });
  },

  findById(db: Db, id: string) {
    return db.group.findUnique({ where: { id } });
  },

  findByInviteCode(db: Db, inviteCode: string) {
    return db.group.findUnique({ where: { inviteCode }, select: { id: true } });
  },

  /** Nhóm mà user đang là thành viên ACTIVE (+ vai trò của chính user, + số thành viên active). */
  listForUser(db: Db, userId: string, status?: GroupStatus) {
    return db.group.findMany({
      where: { ...(status && { status }), members: { some: { userId, isActive: true } } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        status: true,
        createdAt: true,
        members: { where: { userId, isActive: true }, select: { role: true }, take: 1 },
        _count: { select: { members: { where: { isActive: true } } } },
      },
    });
  },

  updateName(db: Db, id: string, name: string) {
    return db.group.update({ where: { id }, data: { name } });
  },

  setStatus(db: Db, id: string, status: GroupStatus) {
    return db.group.update({ where: { id }, data: { status } });
  },

  setInvite(db: Db, id: string, inviteCode: string, inviteExpiresAt: Date) {
    return db.group.update({ where: { id }, data: { inviteCode, inviteExpiresAt } });
  },
};
