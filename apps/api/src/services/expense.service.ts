import { prisma } from '../config/prisma';
import { buildSplits } from '../domain/buildSplits';
import { SplitError } from '../domain/splitError';
import type { Db } from '../lib/db';
import { AppError } from '../lib/errors';
import { withGroup } from '../lib/withGroup';
import { type ExpenseRecord, expenseRepository } from '../repositories/expense.repository';
import { memberRepository } from '../repositories/member.repository';
import type { ExpenseInput } from '../schemas/expense.schema';
import { requireMember } from './access';

const notFound = () => new AppError(404, 'EXPENSE_NOT_FOUND', 'Không tìm thấy hóa đơn');

/** Hóa đơn "bị khóa" nếu người trả HOẶC bất kỳ người được chia nào đã bị ẩn (is_active = false). */
const isLocked = (e: ExpenseRecord) => !e.paidBy.isActive || e.splits.some((s) => !s.isActive);

function assertEditable(e: ExpenseRecord): void {
  if (isLocked(e)) {
    throw new AppError(409, 'EXPENSE_LOCKED', 'Hóa đơn có thành viên đã bị ẩn khỏi nhóm nên không thể sửa/xóa');
  }
}

function assertVersion(e: ExpenseRecord, version: number): void {
  if (e.version !== version) {
    throw new AppError(409, 'VERSION_CONFLICT', 'Hóa đơn vừa được người khác thay đổi, hãy tải lại rồi thử lại');
  }
}

/** Tính các dòng chia (thuần, chạy TRƯỚC khi mở transaction để lỗi dữ liệu không giữ khóa). */
function computeSplits(input: ExpenseInput) {
  try {
    return buildSplits(input.totalAmount, input);
  } catch (err) {
    if (err instanceof SplitError) throw new AppError(400, err.code, err.message);
    throw err;
  }
}

/**
 * Kiểm tra 100% member_id trong payload (người trả + toàn bộ splits) thuộc ĐÚNG nhóm và đang active,
 * đồng thời khóa các dòng đó FOR SHARE. Thiếu bất kỳ id nào => 400.
 */
async function assertAllMembersActive(db: Db, groupId: string, input: ExpenseInput): Promise<void> {
  const ids = [...new Set([input.paidByMemberId, ...input.splits.map((s) => s.memberId)])];
  const found = await memberRepository.lockActiveForShare(db, groupId, ids);
  if (found.length !== ids.length) {
    throw new AppError(400, 'INVALID_MEMBERS', 'Có thành viên không thuộc nhóm này hoặc đã bị ẩn');
  }
}

const fieldsOf = (input: ExpenseInput) => ({
  title: input.title,
  totalAmount: input.totalAmount,
  splitType: input.splitType,
  paidByMemberId: input.paidByMemberId,
  receiptImageUrl: input.receiptImageUrl ?? null,
});

export function toExpenseDto(e: ExpenseRecord, userId: string) {
  return {
    id: e.id,
    title: e.title,
    totalAmount: e.totalAmount,
    splitType: e.splitType,
    receiptImageUrl: e.receiptImageUrl,
    version: e.version,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    createdByMe: e.createdByUserId === userId,
    locked: isLocked(e),
    paidBy: e.paidBy,
    splits: e.splits.map((s) => ({
      memberId: s.memberId,
      displayName: s.displayName,
      isActive: s.isActive,
      shareWeight: s.shareWeight,
      owedAmount: s.owedAmount,
    })),
  };
}

export const expenseService = {
  /** Ghi bảng con expenses => FOR SHARE. Mọi thành viên active đều được tạo hóa đơn. */
  async create(groupId: string, userId: string, input: ExpenseInput) {
    const splits = computeSplits(input);
    return withGroup(groupId, 'share', async (tx) => {
      await requireMember(tx, groupId, userId);
      await assertAllMembersActive(tx, groupId, input);
      const created = await expenseRepository.create(tx, { groupId, userId, fields: fieldsOf(input), splits });
      return toExpenseDto(created, userId);
    });
  },

  /**
   * Sửa hóa đơn với OPTIMISTIC LOCKING. Hai người cùng sửa từ version N: người thứ hai chờ row-lock,
   * đọc lại điều kiện `version = N` thấy đã thành N+1 => count 0 => 409 và rollback (splits không bị đụng).
   */
  async update(groupId: string, userId: string, expenseId: string, version: number, input: ExpenseInput) {
    const splits = computeSplits(input);
    return withGroup(groupId, 'share', async (tx) => {
      await requireMember(tx, groupId, userId);
      const existing = await expenseRepository.findInGroup(tx, groupId, expenseId);
      if (!existing) throw notFound();
      assertEditable(existing);
      assertVersion(existing, version);
      await assertAllMembersActive(tx, groupId, input);

      const changed = await expenseRepository.updateWithVersion(tx, { groupId, expenseId, version, userId, fields: fieldsOf(input) });
      if (changed !== 1) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Hóa đơn vừa được người khác thay đổi, hãy tải lại rồi thử lại');
      }
      await expenseRepository.replaceSplits(tx, expenseId, splits);

      const updated = await expenseRepository.findInGroup(tx, groupId, expenseId);
      if (!updated) throw notFound();
      return toExpenseDto(updated, userId);
    });
  },

  /** Xóa mềm (deleted_at) cũng theo version để không xóa nhầm bản đã bị người khác sửa. */
  remove(groupId: string, userId: string, expenseId: string, version: number) {
    return withGroup(groupId, 'share', async (tx) => {
      await requireMember(tx, groupId, userId);
      const existing = await expenseRepository.findInGroup(tx, groupId, expenseId);
      if (!existing) throw notFound();
      assertEditable(existing);
      assertVersion(existing, version);
      const changed = await expenseRepository.softDelete(tx, { groupId, expenseId, version, userId });
      if (changed !== 1) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Hóa đơn vừa được người khác thay đổi, hãy tải lại rồi thử lại');
      }
    });
  },

  async get(groupId: string, userId: string, expenseId: string) {
    await requireMember(prisma, groupId, userId);
    const e = await expenseRepository.findInGroup(prisma, groupId, expenseId);
    if (!e) throw notFound();
    return toExpenseDto(e, userId);
  },

  async list(groupId: string, userId: string, query: { limit: number; cursor?: string }) {
    await requireMember(prisma, groupId, userId);
    const { items, nextCursor } = await expenseRepository.list(prisma, groupId, query);
    return { expenses: items.map((e) => toExpenseDto(e, userId)), nextCursor };
  },
};
