import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../lib/db';
import { mapSettlement, settlementRepository } from './settlement.repository';

const G = '11111111-1111-4111-8111-111111111111';
const sqlOf = (call: unknown[]) => (call[0] as string[]).join('?').replace(/\s+/g, ' ');

describe('upsertQrDraft (SQL nguyên tử)', () => {
  const run = async (rows: unknown[]) => {
    const queryRaw = vi.fn().mockResolvedValue(rows);
    const db = { $queryRaw: queryRaw } as unknown as Db;
    const result = await settlementRepository.upsertQrDraft(db, { groupId: G, payerMemberId: 'p', receiverMemberId: 'r', amount: 10_000_000_000, referenceCode: 'SESABC123', userId: 'u' });
    return { queryRaw, result };
  };

  it('một câu INSERT ... ON CONFLICT khớp đúng partial index uq_one_draft_per_pair, giữ reference_code cũ', async () => {
    const { queryRaw } = await run([{ id: 's1', reference_code: 'SESABC123', inserted: true }]);
    const sql = sqlOf(queryRaw.mock.calls[0]!);
    expect(sql).toContain('INSERT INTO settlements');
    expect(sql).toContain("ON CONFLICT (group_id, payer_member_id, receiver_member_id) WHERE status = 'AWAITING_PROOF'");
    expect(sql).toContain('DO UPDATE SET amount = EXCLUDED.amount, created_at = now()');
    expect(sql).not.toMatch(/DO UPDATE SET[^R]*reference_code/); // không ghi đè mã
    expect(sql).toContain('RETURNING');
    expect(sql).toContain('(xmax = 0) AS inserted');
  });

  it('tham số: số tiền là bigint (10 tỷ vượt int32), các id ép ::uuid', async () => {
    const { queryRaw } = await run([{ id: 's1', reference_code: 'SESABC123', inserted: true }]);
    const values = queryRaw.mock.calls[0]!.slice(1);
    expect(values).toContain(10_000_000_000n);
    expect(sqlOf(queryRaw.mock.calls[0]!)).toContain('::uuid');
    expect(values).toEqual([G, 'p', 'r', 10_000_000_000n, 'SESABC123', 'u']);
  });

  it('ánh xạ kết quả: inserted true/false', async () => {
    expect((await run([{ id: 's1', reference_code: 'SESABC123', inserted: true }])).result).toEqual({ id: 's1', referenceCode: 'SESABC123', inserted: true });
    expect((await run([{ id: 's1', reference_code: 'SESOLD111', inserted: false }])).result).toEqual({ id: 's1', referenceCode: 'SESOLD111', inserted: false });
  });
});

describe('createCash / transition / count', () => {
  it('createCash: PENDING, reference_code NULL, có submittedAt', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'c1' });
    const id = await settlementRepository.createCash({ settlement: { create } } as unknown as Db, { groupId: G, payerMemberId: 'p', receiverMemberId: 'r', amount: 5000, userId: 'u' });
    const data = create.mock.calls[0]![0].data;
    expect(id).toBe('c1');
    expect(data).toMatchObject({ method: 'CASH', status: 'PENDING', referenceCode: null, amount: 5000n, createdByUserId: 'u' });
    expect(data.submittedAt).toBeInstanceOf(Date);
  });

  it('transition: WHERE kèm groupId, status IN (from), đúng receiverMemberId; chỉ thêm điều kiện bên được truyền', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = { settlement: { updateMany } } as unknown as Db;
    const n = await settlementRepository.transition(db, { groupId: G, settlementId: 's1', from: ['PENDING', 'DISPUTED'], to: 'CONFIRMED', receiverMemberId: 'r', data: { confirmedAt: new Date(0) } });
    expect(n).toBe(1);
    expect(updateMany.mock.calls[0]![0]).toEqual({
      where: { id: 's1', groupId: G, status: { in: ['PENDING', 'DISPUTED'] }, receiverMemberId: 'r' },
      data: { confirmedAt: new Date(0), status: 'CONFIRMED' },
    });
    await settlementRepository.transition(db, { groupId: G, settlementId: 's1', from: ['AWAITING_PROOF'], to: 'PENDING', payerMemberId: 'p' });
    expect(updateMany.mock.calls[1]![0].where).toEqual({ id: 's1', groupId: G, status: { in: ['AWAITING_PROOF'] }, payerMemberId: 'p' });
  });

  it('countInFlightForPair chỉ đếm PENDING và DISPUTED của đúng cặp', async () => {
    const count = vi.fn().mockResolvedValue(3);
    expect(await settlementRepository.countInFlightForPair({ settlement: { count } } as unknown as Db, G, 'p', 'r')).toBe(3);
    expect(count.mock.calls[0]![0].where).toEqual({ groupId: G, payerMemberId: 'p', receiverMemberId: 'r', status: { in: ['PENDING', 'DISPUTED'] } });
  });

  it('listActive / listHistory lọc đúng nhóm trạng thái', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const db = { settlement: { findMany } } as unknown as Db;
    await settlementRepository.listActive(db, G);
    await settlementRepository.listHistory(db, G, 10);
    expect(findMany.mock.calls[0]![0].where).toEqual({ groupId: G, status: { in: ['AWAITING_PROOF', 'PENDING', 'DISPUTED'] } });
    expect(findMany.mock.calls[1]![0].where).toEqual({ groupId: G, status: { in: ['CONFIRMED', 'REJECTED', 'CANCELLED'] } });
    expect(findMany.mock.calls[1]![0].take).toBe(10);
  });
});

describe('mapSettlement', () => {
  const row = (user: unknown) => ({
    id: 's', amount: 250_000n, method: 'QR', referenceCode: 'SESABC123', proofImageUrl: null, status: 'PENDING', statusReason: null,
    createdAt: new Date(0), submittedAt: null, confirmedAt: null,
    payerMember: { id: 'p', displayName: 'P', userId: 'up', isActive: true },
    receiverMember: { id: 'r', displayName: 'R', userId: 'ur', isActive: true, user },
  });

  it('bigint -> number; bank chỉ có khi đủ mã ngân hàng + số tài khoản', () => {
    expect(mapSettlement(row({ fullName: 'A', bankCode: 'VCB', bankAccountNumber: '012345' }) as never)).toMatchObject({
      amount: 250_000, receiver: { bank: { fullName: 'A', bankCode: 'VCB', accountNumber: '012345' } },
    });
    expect(mapSettlement(row({ fullName: 'A', bankCode: 'VCB', bankAccountNumber: null }) as never).receiver.bank).toBeNull();
    expect(mapSettlement(row(null) as never).receiver.bank).toBeNull();
  });

  it('ném lỗi nếu số tiền vượt ngưỡng an toàn', () => {
    expect(() => mapSettlement({ ...row(null), amount: BigInt(Number.MAX_SAFE_INTEGER) + 1n } as never)).toThrow(RangeError);
  });
});
