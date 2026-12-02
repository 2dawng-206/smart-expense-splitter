import { describe, expect, it } from 'vitest';
import { type LedgerExpense, type LedgerSettlement, type SettlementStatusName, assertZeroSum, computeBalances } from './ledger';
import { LedgerError } from './ledgerError';

const IDS = ['A', 'B', 'C'];
const expense = (paidByMemberId: string, totalAmount: number, splits: [string, number][]): LedgerExpense => ({
  paidByMemberId, totalAmount, splits: splits.map(([memberId, owedAmount]) => ({ memberId, owedAmount })),
});
const settle = (payerMemberId: string, receiverMemberId: string, amount: number, status: SettlementStatusName): LedgerSettlement => ({
  payerMemberId, receiverMemberId, amount, status,
});
const dinner = expense('A', 300, [['A', 100], ['B', 100], ['C', 100]]); // A trả 300, chia đều 3 người
const view = (r: ReturnType<typeof computeBalances>) => r.map((b) => [b.memberId, b.net, b.effectiveNet]);

describe('computeBalances — net / effective_net', () => {
  it('không có giao dịch => toàn bộ bằng 0', () => {
    expect(view(computeBalances(IDS, [], []))).toEqual([['A', 0, 0], ['B', 0, 0], ['C', 0, 0]]);
  });

  it('người trả được nợ phần của người khác; người ăn nợ phần mình', () => {
    expect(view(computeBalances(IDS, [dinner], []))).toEqual([['A', 200, 200], ['B', -100, -100], ['C', -100, -100]]);
  });

  it('cộng dồn nhiều hóa đơn, người trả không nằm trong splits vẫn đúng', () => {
    const r = computeBalances(IDS, [dinner, expense('C', 90, [['A', 30], ['B', 60]])], []);
    expect(view(r)).toEqual([['A', 170, 170], ['B', -160, -160], ['C', -10, -10]]);
  });

  describe('trạng thái settlement ảnh hưởng net / effective_net thế nào', () => {
    const run = (status: SettlementStatusName) => view(computeBalances(IDS, [dinner], [settle('B', 'A', 100, status)]));

    it('CONFIRMED: trừ cả net lẫn effective_net', () => {
      expect(run('CONFIRMED')).toEqual([['A', 100, 100], ['B', 0, 0], ['C', -100, -100]]);
    });
    it.each(['PENDING', 'DISPUTED'] as const)('%s: chỉ trừ effective_net, net giữ nguyên', (s) => {
      expect(run(s)).toEqual([['A', 200, 100], ['B', -100, 0], ['C', -100, -100]]);
    });
    it.each(['AWAITING_PROOF', 'REJECTED', 'CANCELLED'] as const)('%s: không ảnh hưởng gì', (s) => {
      expect(run(s)).toEqual([['A', 200, 200], ['B', -100, -100], ['C', -100, -100]]);
    });
  });

  it('trả đủ & đã xác nhận => số dư về 0', () => {
    const r = computeBalances(IDS, [dinner], [settle('B', 'A', 100, 'CONFIRMED'), settle('C', 'A', 100, 'CONFIRMED')]);
    expect(view(r)).toEqual([['A', 0, 0], ['B', 0, 0], ['C', 0, 0]]);
  });

  it('trả dư (overpay) cho ra số dư ngược dấu nhưng tổng vẫn 0', () => {
    const r = computeBalances(IDS, [dinner], [settle('B', 'A', 150, 'CONFIRMED')]);
    expect(r.find((b) => b.memberId === 'B')).toMatchObject({ net: 50 });
    expect(r.reduce((s, b) => s + b.net, 0)).toBe(0);
  });

  it('kết quả luôn sắp theo memberId bằng `<` và Σ net = Σ effective_net = 0', () => {
    const r = computeBalances(['c', 'B', 'a'], [expense('a', 30, [['B', 10], ['c', 20]])], [settle('B', 'a', 5, 'PENDING')]);
    expect(r.map((b) => b.memberId)).toEqual(['B', 'a', 'c']);
    expect(r.reduce((s, b) => s + b.net, 0)).toBe(0);
    expect(r.reduce((s, b) => s + b.effectiveNet, 0)).toBe(0);
  });

  it('thành viên đã ẩn vẫn nằm trong sổ cái (chỉ cần có trong danh sách)', () => {
    expect(computeBalances(['A', 'hidden'], [expense('A', 50, [['hidden', 50]])], []).find((b) => b.memberId === 'hidden')?.net).toBe(-50);
  });
});

describe('computeBalances — bất biến & dữ liệu hỏng', () => {
  const code = (fn: () => unknown) => {
    try { fn(); } catch (e) { return (e as LedgerError).code; }
    return 'NO_ERROR';
  };

  it('hóa đơn có Σ phần chia ≠ tổng => EXPENSE_INCONSISTENT', () => {
    expect(code(() => computeBalances(IDS, [expense('A', 300, [['A', 100], ['B', 100]])], []))).toBe('EXPENSE_INCONSISTENT');
  });
  it('người trả / người chia / settlement trỏ tới member lạ => UNKNOWN_MEMBER', () => {
    expect(code(() => computeBalances(IDS, [expense('X', 10, [['A', 10]])], []))).toBe('UNKNOWN_MEMBER');
    expect(code(() => computeBalances(IDS, [expense('A', 10, [['X', 10]])], []))).toBe('UNKNOWN_MEMBER');
    expect(code(() => computeBalances(IDS, [], [settle('A', 'X', 5, 'CONFIRMED')]))).toBe('UNKNOWN_MEMBER');
    expect(code(() => computeBalances(IDS, [], [settle('X', 'A', 5, 'PENDING')]))).toBe('UNKNOWN_MEMBER');
  });
  it('settlement REJECTED trỏ member lạ thì bị bỏ qua (không ảnh hưởng số dư)', () => {
    expect(code(() => computeBalances(IDS, [], [settle('A', 'X', 5, 'REJECTED')]))).toBe('NO_ERROR');
  });
  it('memberId trùng trong danh sách => DUPLICATE_MEMBER', () => {
    expect(code(() => computeBalances(['A', 'A'], [], []))).toBe('DUPLICATE_MEMBER');
  });
  it('số tiền không nguyên / vượt ngưỡng an toàn => INVALID_AMOUNT', () => {
    expect(code(() => computeBalances(IDS, [], [settle('A', 'B', 1.5, 'CONFIRMED')]))).toBe('INVALID_AMOUNT');
    expect(code(() => computeBalances(IDS, [], [settle('A', 'B', Number.MAX_SAFE_INTEGER, 'CONFIRMED'), settle('A', 'B', 10, 'CONFIRMED')]))).toBe('INVALID_AMOUNT');
  });
});

describe('assertZeroSum', () => {
  it('Σ = 0 thì qua', () => expect(() => assertZeroSum(new Map([['A', 5], ['B', -5]]), 'net')).not.toThrow());
  it('Σ ≠ 0 thì ném UNBALANCED (kể cả lệch 1 đồng)', () => {
    expect(() => assertZeroSum(new Map([['A', 5], ['B', -4]]), 'net')).toThrow(/Tổng net phải bằng 0/);
    expect(() => assertZeroSum(new Map([['A', 1]]), 'effective_net')).toThrow(LedgerError);
  });
});

describe('tích hợp ledger -> optimizer với case phản chứng (+5, +4, -4, -3, -2)', async () => {
  const { optimizeTransfers } = await import('./settleOptimizer');
  it('2 hóa đơn tạo đúng số dư, DP gợi ý 3 lệnh', () => {
    const ids = ['A', 'B', 'C', 'D', 'E'];
    const balances = computeBalances(ids, [expense('A', 5, [['D', 3], ['E', 2]]), expense('B', 4, [['C', 4]])], []);
    expect(balances.map((b) => b.effectiveNet)).toEqual([5, 4, -4, -3, -2]);
    expect(optimizeTransfers(balances.map((b) => ({ memberId: b.memberId, amount: b.effectiveNet }))).transfers).toHaveLength(3);
  });
});
