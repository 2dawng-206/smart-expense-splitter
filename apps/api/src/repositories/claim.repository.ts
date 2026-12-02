import type { ClaimStatus, Prisma } from '@prisma/client';
import type { Db } from '../lib/db';

const claimSelect = {
  id: true,
  status: true,
  createdAt: true,
  claimantUserId: true,
  targetMemberId: true,
  targetMember: { select: { id: true, displayName: true } },
  claimant: { select: { fullName: true, email: true, avatarUrl: true } },
} satisfies Prisma.MemberClaimSelect;

export type ClaimRow = Prisma.MemberClaimGetPayload<{ select: typeof claimSelect }>;

export const claimRepository = {
  create(db: Db, data: { groupId: string; targetMemberId: string; claimantUserId: string }): Promise<ClaimRow> {
    return db.memberClaim.create({ data, select: claimSelect });
  },

  findInGroup(db: Db, groupId: string, claimId: string): Promise<ClaimRow | null> {
    return db.memberClaim.findFirst({ where: { id: claimId, groupId }, select: claimSelect });
  },

  listForGroup(db: Db, groupId: string, status?: ClaimStatus): Promise<ClaimRow[]> {
    return db.memberClaim.findMany({
      where: { groupId, ...(status && { status }) },
      select: claimSelect,
      orderBy: { createdAt: 'desc' },
    });
  },

  listForUser(db: Db, groupId: string, userId: string, status?: ClaimStatus): Promise<ClaimRow[]> {
    return db.memberClaim.findMany({
      where: { groupId, claimantUserId: userId, ...(status && { status }) },
      select: claimSelect,
      orderBy: { createdAt: 'desc' },
    });
  },

  /** Chuyển PENDING -> APPROVED/REJECTED có điều kiện nguyên tử. count = 0 nghĩa là đã có người xử lý trước. */
  async review(
    db: Db,
    p: { groupId: string; claimId: string; to: 'APPROVED' | 'REJECTED'; reviewerUserId: string },
  ): Promise<number> {
    const r = await db.memberClaim.updateMany({
      where: { id: p.claimId, groupId: p.groupId, status: 'PENDING' },
      data: { status: p.to, reviewedByUserId: p.reviewerUserId },
    });
    return r.count;
  },

  /** Khi 1 claim được duyệt: các claim PENDING khác cùng đích bị từ chối. */
  async rejectOthersForTarget(
    db: Db,
    p: { groupId: string; targetMemberId: string; exceptClaimId: string; reviewerUserId: string },
  ): Promise<number> {
    const r = await db.memberClaim.updateMany({
      where: { groupId: p.groupId, targetMemberId: p.targetMemberId, status: 'PENDING', id: { not: p.exceptClaimId } },
      data: { status: 'REJECTED', reviewedByUserId: p.reviewerUserId },
    });
    return r.count;
  },

  /** Hệ thống tự từ chối (không có người duyệt): đích bị ẩn / claimant rời nhóm. */
  async rejectPendingForTarget(db: Db, groupId: string, targetMemberId: string): Promise<number> {
    const r = await db.memberClaim.updateMany({
      where: { groupId, targetMemberId, status: 'PENDING' },
      data: { status: 'REJECTED' },
    });
    return r.count;
  },

  async rejectPendingByClaimant(db: Db, groupId: string, claimantUserId: string): Promise<number> {
    const r = await db.memberClaim.updateMany({
      where: { groupId, claimantUserId, status: 'PENDING' },
      data: { status: 'REJECTED' },
    });
    return r.count;
  },
};
