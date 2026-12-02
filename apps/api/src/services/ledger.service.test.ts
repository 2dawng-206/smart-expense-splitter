import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fakeTx, transactionMock } = vi.hoisted(() => ({ fakeTx: { tag: 'tx' }, transactionMock: vi.fn() }));
vi.mock('../config/prisma', () => ({ prisma: { $transaction: transactionMock } }));
vi.mock('../repositories/member.repository');
vi.mock('../repositories/ledger.repository');

import { ledgerRepository as ledger } from '../repositories/ledger.repository';
import { memberRepository as members } from '../repositories/member.repository';
import { ledgerService } from './ledger.service';
import { ADMIN_USER, G, member } from './testkit';

const mem = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, displayName: name, isActive: true, userId: `u-${id}`, hasBankInfo: false, ...over });
const exp = (paidBy: string, total: number, splits: [string, number][]) => ({
  paidByMemberId: paidBy, totalAmount: total, splits: splits.map(([memberId, owedAmount]) => ({ memberId, owedAmount })),
});

beforeEach(() => {
  vi.resetAllMocks();
  transactionMock.mockImplementation(async (fn: (t: unknown) => unknown) => fn(fakeTx));
  vi.mocked(members.findActiveByUser).mockResolvedValue(member({ id: 'A' }));
});

describe('ledgerService.getBalances', () => {
  const counterCase = () =>
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: ['A', 'B', 'C', 'D', 'E'].map((id) => mem(id, `Người ${id}`)),
      // A: +5, B: +4, C: -4, D: -3, E: -2  (case phản chứng)
      expenses: [exp('A', 5, [['D', 3], ['E', 2]]), exp('B', 4, [['C', 4]])],
      settlements: [],
    });

  it('case phản chứng qua dữ liệu thật của nhóm: số dư +5,+4,-4,-3,-2 và gợi ý đúng 3 lệnh (DP)', async () => {
    counterCase();
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(r.algorithm).toBe('DP');
    expect(r.members.map((m) => [m.memberId, m.net, m.effectiveNet])).toEqual([
      ['A', 5, 5], ['B', 4, 4], ['C', -4, -4], ['D', -3, -3], ['E', -2, -2],
    ]);
    expect(r.suggestedTransfers).toHaveLength(3);
    expect(r.suggestedTransfers.map((t) => [t.from.memberId, t.to.memberId, t.amount])).toEqual([
      ['C', 'B', 4], ['D', 'A', 3], ['E', 'A', 2],
    ]);
    expect(r.suggestedTransfers[0]!.from.displayName).toBe('Người C');
  });

  it('đọc trong transaction REPEATABLE READ (snapshot nhất quán), truyền groupId xuống repository', async () => {
    counterCase();
    await ledgerService.getBalances(G, ADMIN_USER);
    expect(transactionMock.mock.calls[0]![1]).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    expect(ledger.loadInputs).toHaveBeenCalledWith(fakeTx, G);
  });

  it('gợi ý dựa trên effective_net: khoản PENDING đã được tính, net vẫn chưa đổi', async () => {
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: [mem('A', 'An'), mem('B', 'Bình')],
      expenses: [exp('A', 100, [['B', 100]])],
      settlements: [{ payerMemberId: 'B', receiverMemberId: 'A', amount: 100, status: 'PENDING' }],
    });
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(r.members.find((m) => m.memberId === 'A')).toMatchObject({ net: 100, effectiveNet: 0 });
    expect(r.suggestedTransfers).toEqual([]); // đã trả, đang chờ xác nhận => không gợi ý trả lần nữa
  });

  it('settlement CONFIRMED làm net và effective_net cùng về 0', async () => {
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: [mem('A', 'An'), mem('B', 'Bình')],
      expenses: [exp('A', 100, [['B', 100]])],
      settlements: [{ payerMemberId: 'B', receiverMemberId: 'A', amount: 100, status: 'CONFIRMED' }],
    });
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(r.members.every((m) => m.net === 0 && m.effectiveNet === 0)).toBe(true);
  });

  it('thành viên đã ẩn vẫn có số dư, hiển thị sau người đang hoạt động; đánh dấu isVirtual / isMe', async () => {
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: [mem('A', 'An'), mem('H', 'Ẩn', { isActive: false }), mem('V', 'Ảo', { userId: null })],
      expenses: [exp('A', 90, [['A', 30], ['H', 30], ['V', 30]])],
      settlements: [],
    });
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(r.members.map((m) => m.memberId)).toEqual(['A', 'V', 'H']);
    expect(r.members.find((m) => m.memberId === 'H')).toMatchObject({ isActive: false, net: -30 });
    expect(r.members.find((m) => m.memberId === 'V')).toMatchObject({ isVirtual: true, isMe: false });
    expect(r.members.find((m) => m.memberId === 'A')).toMatchObject({ isMe: true, isVirtual: false });
  });

  it('canReceiveQr: chỉ thành viên thật đã điền ngân hàng', async () => {
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: [mem('A', 'An', { hasBankInfo: true }), mem('B', 'Bình'), mem('V', 'Ảo', { userId: null, hasBankInfo: true })],
      expenses: [],
      settlements: [],
    });
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(Object.fromEntries(r.members.map((m) => [m.memberId, m.canReceiveQr]))).toEqual({ A: true, B: false, V: false });
  });

  it('n > ngưỡng (env.DP_THRESHOLD = 18) => Greedy', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `m${String(i).padStart(2, '0')}`);
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: ids.map((id) => mem(id, id)),
      expenses: [exp('m00', 190, ids.slice(1).map((id) => [id, 10] as [string, number]).concat([['m00', 0]]))],
      settlements: [],
    });
    vi.mocked(members.findActiveByUser).mockResolvedValue(member({ id: 'm00' }));
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(r.algorithm).toBe('GREEDY');
    expect(r.suggestedTransfers).toHaveLength(19);
  });

  it('kết quả JSON.stringify được (không còn bigint)', async () => {
    counterCase();
    const r = await ledgerService.getBalances(G, ADMIN_USER);
    expect(() => JSON.stringify(r)).not.toThrow();
  });

  it('người ngoài nhóm => 404 và không nạp dữ liệu', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValue(null);
    await expect(ledgerService.getBalances(G, 'stranger')).rejects.toMatchObject({ status: 404 });
    expect(ledger.loadInputs).not.toHaveBeenCalled();
  });

  it('dữ liệu hỏng (Σ phần chia ≠ tổng hóa đơn) => ném LedgerError chứ không trả số sai', async () => {
    vi.mocked(ledger.loadInputs).mockResolvedValue({
      members: [mem('A', 'An'), mem('B', 'Bình')],
      expenses: [exp('A', 100, [['B', 99]])],
      settlements: [],
    });
    await expect(ledgerService.getBalances(G, ADMIN_USER)).rejects.toMatchObject({ name: 'LedgerError', code: 'EXPENSE_INCONSISTENT' });
  });
});
