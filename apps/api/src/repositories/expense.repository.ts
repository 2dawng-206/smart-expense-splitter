import type { Prisma, SplitType } from '@prisma/client';
import type { SplitRow } from '../domain/buildSplits';
import type { Db } from '../lib/db';
import { toBigInt, toSafeNumber } from '../lib/money';

const expenseSelect = {
  id: true,
  title: true,
  totalAmount: true,
  splitType: true,
  receiptImageUrl: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  createdByUserId: true,
  paidBy: { select: { id: true, displayName: true, isActive: true } },
  splits: {
    select: {
      memberId: true,
      shareWeight: true,
      owedAmount: true,
      member: { select: { displayName: true, isActive: true } },
    },
    orderBy: { memberId: 'asc' },
  },
} satisfies Prisma.ExpenseSelect;

type ExpenseRow = Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>;

/** Bản ghi hóa đơn ở tầng domain: MỌI cột tiền đã là `number` an toàn (không còn bigint). */
export interface ExpenseRecord {
  id: string;
  title: string;
  totalAmount: number;
  splitType: SplitType;
  receiptImageUrl: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdByUserId: string;
  paidBy: { id: string; displayName: string; isActive: boolean };
  splits: { memberId: string; displayName: string; isActive: boolean; shareWeight: number; owedAmount: number }[];
}

/** Convert tường minh bigint -> number (kèm kiểm tra isSafeInteger) ngay ở tầng Repository. */
export function mapExpense(row: ExpenseRow): ExpenseRecord {
  return {
    id: row.id,
    title: row.title,
    totalAmount: toSafeNumber(row.totalAmount),
    splitType: row.splitType,
    receiptImageUrl: row.receiptImageUrl,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdByUserId: row.createdByUserId,
    paidBy: row.paidBy,
    splits: row.splits.map((s) => ({
      memberId: s.memberId,
      displayName: s.member.displayName,
      isActive: s.member.isActive,
      shareWeight: s.shareWeight,
      owedAmount: toSafeNumber(s.owedAmount),
    })),
  };
}

export interface ExpenseFields {
  title: string;
  totalAmount: number;
  splitType: SplitType;
  paidByMemberId: string;
  receiptImageUrl: string | null;
}

const splitData = (splits: SplitRow[]) =>
  splits.map((s) => ({ memberId: s.memberId, shareWeight: s.shareWeight, owedAmount: toBigInt(s.owedAmount) }));

/** Mọi truy vấn đều kèm groupId (IDOR) và deletedAt: null (hóa đơn đã xóa mềm coi như không tồn tại). */
export const expenseRepository = {
  async create(db: Db, p: { groupId: string; userId: string; fields: ExpenseFields; splits: SplitRow[] }): Promise<ExpenseRecord> {
    const row = await db.expense.create({
      data: {
        groupId: p.groupId,
        createdByUserId: p.userId,
        updatedByUserId: p.userId,
        ...p.fields,
        totalAmount: toBigInt(p.fields.totalAmount),
        splits: { create: splitData(p.splits) },
      },
      select: expenseSelect,
    });
    return mapExpense(row);
  },

  async findInGroup(db: Db, groupId: string, expenseId: string): Promise<ExpenseRecord | null> {
    const row = await db.expense.findFirst({ where: { id: expenseId, groupId, deletedAt: null }, select: expenseSelect });
    return row && mapExpense(row);
  },

  async list(db: Db, groupId: string, p: { limit: number; cursor?: string }) {
    const rows = await db.expense.findMany({
      where: { groupId, deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: p.limit + 1,
      ...(p.cursor && { cursor: { id: p.cursor }, skip: 1 }),
      select: expenseSelect,
    });
    const hasMore = rows.length > p.limit;
    const items = (hasMore ? rows.slice(0, p.limit) : rows).map(mapExpense);
    return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
  },

  /**
   * OPTIMISTIC LOCKING: chỉ cập nhật nếu version trong DB vẫn bằng version client đã đọc.
   * Trả về số dòng đổi (1 = thắng; 0 = ai đó đã sửa/xóa trước). Đồng thời tăng version.
   */
  async updateWithVersion(
    db: Db,
    p: { groupId: string; expenseId: string; version: number; userId: string; fields: ExpenseFields },
  ): Promise<number> {
    const r = await db.expense.updateMany({
      where: { id: p.expenseId, groupId: p.groupId, version: p.version, deletedAt: null },
      data: {
        ...p.fields,
        totalAmount: toBigInt(p.fields.totalAmount),
        updatedByUserId: p.userId,
        updatedAt: new Date(),
        version: { increment: 1 },
      },
    });
    return r.count;
  },

  async replaceSplits(db: Db, expenseId: string, splits: SplitRow[]): Promise<void> {
    await db.expenseSplit.deleteMany({ where: { expenseId } });
    await db.expenseSplit.createMany({ data: splitData(splits).map((s) => ({ ...s, expenseId })) });
  },

  async softDelete(db: Db, p: { groupId: string; expenseId: string; version: number; userId: string }): Promise<number> {
    const r = await db.expense.updateMany({
      where: { id: p.expenseId, groupId: p.groupId, version: p.version, deletedAt: null },
      data: { deletedAt: new Date(), updatedByUserId: p.userId, updatedAt: new Date(), version: { increment: 1 } },
    });
    return r.count;
  },
};
