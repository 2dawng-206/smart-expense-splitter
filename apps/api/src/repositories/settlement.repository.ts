import type { Db } from '../lib/db';

/** Hệ thống tự hủy bản nháp QR (AWAITING_PROOF) khi nhóm bị lưu trữ / thành viên bị ẩn. */
export const settlementRepository = {
  async cancelDraftsForMember(db: Db, groupId: string, memberId: string): Promise<number> {
    const r = await db.settlement.updateMany({
      where: {
        groupId,
        status: 'AWAITING_PROOF',
        OR: [{ payerMemberId: memberId }, { receiverMemberId: memberId }],
      },
      data: { status: 'CANCELLED' },
    });
    return r.count;
  },

  async cancelAllDrafts(db: Db, groupId: string): Promise<number> {
    const r = await db.settlement.updateMany({
      where: { groupId, status: 'AWAITING_PROOF' },
      data: { status: 'CANCELLED' },
    });
    return r.count;
  },
};
