import { describe, expect, it } from 'vitest';
import { mapExpense } from './expense.repository';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'e1', title: 'T', totalAmount: 300_000n, splitType: 'EQUAL' as const, receiptImageUrl: null, version: 2,
  createdAt: new Date(0), updatedAt: new Date(0), createdByUserId: 'u1',
  paidBy: { id: 'm1', displayName: 'A', isActive: true },
  splits: [{ memberId: 'm1', shareWeight: 1, owedAmount: 150_000n, member: { displayName: 'A', isActive: true } }],
  ...over,
});

describe('mapExpense (bigint -> number ở tầng Repository)', () => {
  it('convert cột tiền sang number và JSON.stringify được', () => {
    const rec = mapExpense(row() as never);
    expect(rec.totalAmount).toBe(300_000);
    expect(rec.splits[0]).toMatchObject({ memberId: 'm1', owedAmount: 150_000, displayName: 'A', isActive: true });
    expect(() => JSON.stringify(rec)).not.toThrow();
    expect(typeof rec.totalAmount).toBe('number');
  });

  it('ném lỗi nếu giá trị vượt ngưỡng an toàn (không im lặng mất chính xác)', () => {
    expect(() => mapExpense(row({ totalAmount: BigInt(Number.MAX_SAFE_INTEGER) + 1n }) as never)).toThrow(RangeError);
  });
});
