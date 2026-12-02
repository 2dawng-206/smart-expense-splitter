import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../lib/db';
import { ledgerRepository } from './ledger.repository';

const G = '11111111-1111-4111-8111-111111111111';

function fakeDb(over: { expenses?: unknown[]; settlements?: unknown[] } = {}) {
  const db = {
    groupMember: { findMany: vi.fn().mockResolvedValue([{ id: 'A', displayName: 'An', isActive: false, userId: null, user: null }, { id: 'B', displayName: 'B', isActive: true, userId: 'u', user: { bankCode: 'VCB', bankAccountNumber: '123456' } }]) },
    expense: { findMany: vi.fn().mockResolvedValue(over.expenses ?? []) },
    settlement: { findMany: vi.fn().mockResolvedValue(over.settlements ?? []) },
  };
  return { db, client: db as unknown as Db };
}

describe('ledgerRepository.loadInputs', () => {
  it('loại hóa đơn đã xóa mềm, lọc theo groupId, lấy cả thành viên đã ẩn', async () => {
    const { db, client } = fakeDb();
    const r = await ledgerRepository.loadInputs(client, G);
    expect(db.groupMember.findMany.mock.calls[0]![0].where).toEqual({ groupId: G }); // không lọc isActive
    expect(db.expense.findMany.mock.calls[0]![0].where).toEqual({ groupId: G, deletedAt: null });
    expect(r.members.map((m) => [m.id, m.hasBankInfo])).toEqual([['A', false], ['B', true]]);
  });

  it('chỉ lấy settlement CONFIRMED / PENDING / DISPUTED', async () => {
    const { db, client } = fakeDb();
    await ledgerRepository.loadInputs(client, G);
    expect(db.settlement.findMany.mock.calls[0]![0].where).toEqual({ groupId: G, status: { in: ['CONFIRMED', 'PENDING', 'DISPUTED'] } });
  });

  it('convert bigint -> number ở tầng Repository', async () => {
    const { client } = fakeDb({
      expenses: [{ paidByMemberId: 'A', totalAmount: 300_000n, splits: [{ memberId: 'A', owedAmount: 300_000n }] }],
      settlements: [{ payerMemberId: 'A', receiverMemberId: 'B', amount: 5_000n, status: 'PENDING' }],
    });
    const r = await ledgerRepository.loadInputs(client, G);
    expect(r.expenses[0]).toEqual({ paidByMemberId: 'A', totalAmount: 300_000, splits: [{ memberId: 'A', owedAmount: 300_000 }] });
    expect(r.settlements[0]).toEqual({ payerMemberId: 'A', receiverMemberId: 'B', amount: 5_000, status: 'PENDING' });
    expect(() => JSON.stringify(r)).not.toThrow();
  });

  it('ném lỗi nếu cột tiền vượt ngưỡng an toàn', async () => {
    const { client } = fakeDb({ settlements: [{ payerMemberId: 'A', receiverMemberId: 'B', amount: BigInt(Number.MAX_SAFE_INTEGER) + 1n, status: 'PENDING' }] });
    await expect(ledgerRepository.loadInputs(client, G)).rejects.toThrow(RangeError);
  });
});
