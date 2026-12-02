import { Prisma } from '@prisma/client';
import type { MemberRole } from '@prisma/client';
import type { Db } from '../lib/db';

const memberSelect = {
  id: true,
  userId: true,
  displayName: true,
  role: true,
  isActive: true,
  user: { select: { avatarUrl: true } },
} satisfies Prisma.GroupMemberSelect;

export type MemberRow = Prisma.GroupMemberGetPayload<{ select: typeof memberSelect }>;

/**
 * QUY TẮC IDOR: mọi truy vấn đều kèm groupId; truy vấn theo user luôn lọc isActive = true
 * (user rời rồi vào lại sẽ có 2 dòng, chỉ dòng active mới có hiệu lực).
 */
export const memberRepository = {
  findActiveByUser(db: Db, groupId: string, userId: string): Promise<MemberRow | null> {
    return db.groupMember.findFirst({ where: { groupId, userId, isActive: true }, select: memberSelect });
  },

  findActiveById(db: Db, groupId: string, memberId: string): Promise<MemberRow | null> {
    return db.groupMember.findFirst({ where: { id: memberId, groupId, isActive: true }, select: memberSelect });
  },

  /** Active trước, rồi theo tên. Gồm cả dòng đã ẩn để UI còn hiển thị tên trong hóa đơn cũ. */
  listByGroup(db: Db, groupId: string): Promise<MemberRow[]> {
    return db.groupMember.findMany({
      where: { groupId },
      select: memberSelect,
      orderBy: [{ isActive: 'desc' }, { displayName: 'asc' }, { id: 'asc' }],
    });
  },

  countActiveAdmins(db: Db, groupId: string): Promise<number> {
    return db.groupMember.count({ where: { groupId, role: 'ADMIN', isActive: true } });
  },

  create(
    db: Db,
    data: { groupId: string; userId: string | null; displayName: string; role: MemberRole },
  ): Promise<MemberRow> {
    return db.groupMember.create({ data, select: memberSelect });
  },

  /** Xóa mềm. Trả về số dòng đổi được (0 = đã bị người khác ẩn trước). */
  async deactivate(db: Db, groupId: string, memberId: string): Promise<number> {
    const r = await db.groupMember.updateMany({
      where: { id: memberId, groupId, isActive: true },
      data: { isActive: false },
    });
    return r.count;
  },

  /** Ẩn hồ sơ riêng của claimant, điều kiện nguyên tử theo đúng chủ sở hữu. */
  async deactivateOwn(db: Db, p: { groupId: string; memberId: string; userId: string }): Promise<number> {
    const r = await db.groupMember.updateMany({
      where: { id: p.memberId, groupId: p.groupId, userId: p.userId, isActive: true },
      data: { isActive: false },
    });
    return r.count;
  },

  /**
   * Gắn user vào thành viên ảo bằng ĐIỀU KIỆN NGUYÊN TỬ (userId IS NULL AND is_active).
   * Hai Admin duyệt 2 claim khác nhau cùng đích: UPDATE thứ hai chờ row-lock, đọc lại điều kiện,
   * thấy userId đã khác NULL => count = 0.
   */
  async attachUserToVirtual(
    db: Db,
    p: { groupId: string; targetMemberId: string; userId: string; role: MemberRole },
  ): Promise<number> {
    const r = await db.groupMember.updateMany({
      where: { id: p.targetMemberId, groupId: p.groupId, userId: null, isActive: true },
      data: { userId: p.userId, role: p.role },
    });
    return r.count;
  },

  /**
   * Kiểm tra VÀ khóa (FOR SHARE) các dòng thành viên ACTIVE thuộc đúng nhóm. Trả về các id tìm thấy.
   * - Lọc group_id + is_active => chặn IDOR và chặn dùng thành viên đã ẩn.
   * - FOR SHARE: một thao tác khác (vd duyệt claim) muốn ẩn/đổi hồ sơ này phải chờ ta commit.
   * - ORDER BY id: mọi transaction khóa theo cùng thứ tự => không deadlock giữa các hóa đơn song song.
   */
  async lockActiveForShare(db: Db, groupId: string, memberIds: string[]): Promise<string[]> {
    if (memberIds.length === 0) return [];
    const ids = Prisma.join(memberIds.map((id) => Prisma.sql`${id}::uuid`));
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM group_members
      WHERE group_id = ${groupId}::uuid AND is_active = true AND id IN (${ids})
      ORDER BY id FOR SHARE`;
    return rows.map((r) => r.id);
  },

  /** Hồ sơ đã có giao dịch chưa? (hóa đơn chưa xóa, hoặc settlement PENDING/DISPUTED/CONFIRMED) */
  async hasFinancialActivity(db: Db, memberId: string): Promise<boolean> {
    const expense = await db.expense.findFirst({
      where: { deletedAt: null, OR: [{ paidByMemberId: memberId }, { splits: { some: { memberId } } }] },
      select: { id: true },
    });
    if (expense) return true;
    const settlement = await db.settlement.findFirst({
      where: {
        status: { in: ['PENDING', 'DISPUTED', 'CONFIRMED'] },
        OR: [{ payerMemberId: memberId }, { receiverMemberId: memberId }],
      },
      select: { id: true },
    });
    return settlement !== null;
  },
};
