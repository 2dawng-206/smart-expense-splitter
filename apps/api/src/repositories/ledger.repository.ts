import type { LedgerExpense, LedgerSettlement } from '../domain/ledger';
import type { Db } from '../lib/db';
import { toSafeNumber } from '../lib/money';

export interface LedgerMember {
  id: string;
  displayName: string;
  isActive: boolean;
  userId: string | null;
  /** Người này (thành viên thật) đã điền đủ thông tin ngân hàng => nhận được VietQR */
  hasBankInfo: boolean;
}

export interface LedgerInputs {
  members: LedgerMember[];
  expenses: LedgerExpense[];
  settlements: LedgerSettlement[];
}

export const ledgerRepository = {
  /**
   * Nạp toàn bộ dữ liệu cần để tính số dư của một nhóm. KHÔNG lưu cột số dư: luôn tính khi đọc.
   * - Hóa đơn đã xóa mềm (deleted_at) bị loại.
   * - Thành viên gồm CẢ người đã ẩn (họ vẫn còn số dư).
   * - Settlement chỉ lấy CONFIRMED / PENDING / DISPUTED (AWAITING_PROOF, REJECTED, CANCELLED không ảnh hưởng).
   * Gọi trong transaction REPEATABLE READ để 3 truy vấn nhìn cùng một snapshot.
   */
  async loadInputs(db: Db, groupId: string): Promise<LedgerInputs> {
    const memberRows = await db.groupMember.findMany({
      where: { groupId },
      select: { id: true, displayName: true, isActive: true, userId: true, user: { select: { bankCode: true, bankAccountNumber: true } } },
    });
    const members: LedgerMember[] = memberRows.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      isActive: m.isActive,
      userId: m.userId,
      hasBankInfo: Boolean(m.user?.bankCode && m.user.bankAccountNumber),
    }));

    const expenses = await db.expense.findMany({
      where: { groupId, deletedAt: null },
      select: { paidByMemberId: true, totalAmount: true, splits: { select: { memberId: true, owedAmount: true } } },
    });

    const settlements = await db.settlement.findMany({
      where: { groupId, status: { in: ['CONFIRMED', 'PENDING', 'DISPUTED'] } },
      select: { payerMemberId: true, receiverMemberId: true, amount: true, status: true },
    });

    return {
      members,
      expenses: expenses.map((e) => ({
        paidByMemberId: e.paidByMemberId,
        totalAmount: toSafeNumber(e.totalAmount),
        splits: e.splits.map((s) => ({ memberId: s.memberId, owedAmount: toSafeNumber(s.owedAmount) })),
      })),
      settlements: settlements.map((s) => ({
        payerMemberId: s.payerMemberId,
        receiverMemberId: s.receiverMemberId,
        amount: toSafeNumber(s.amount),
        status: s.status,
      })),
    };
  },
};
