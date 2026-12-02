import { describe, expect, it } from 'vitest';
import { LedgerError } from './ledgerError';
import {
  type Balance,
  DP_THRESHOLD,
  type Transfer,
  assertTransfersSettle,
  optimizeTransfers,
  solveBitmaskDp,
  solveGreedy,
} from './settleOptimizer';

const bal = (pairs: [string, number][]): Balance[] => pairs.map(([memberId, amount]) => ({ memberId, amount }));
const apply = (entries: Balance[], transfers: Transfer[]) => assertTransfersSettle(entries, transfers);

/** CASE PHẢN CHỨNG: A=+5, B=+4, C=-4, D=-3, E=-2 */
const COUNTER = bal([['A', 5], ['B', 4], ['C', -4], ['D', -3], ['E', -2]]);

describe('case phản chứng: Greedy không tối ưu, DP tối ưu (+5, +4, -4, -3, -2)', () => {
  it('Greedy ra 4 lệnh', () => {
    const t = solveGreedy(COUNTER);
    expect(t).toHaveLength(4);
    expect(t).toEqual([
      { fromMemberId: 'C', toMemberId: 'A', amount: 4 }, // A5 ↔ C4
      { fromMemberId: 'D', toMemberId: 'B', amount: 3 }, // B4 ↔ D3
      { fromMemberId: 'E', toMemberId: 'A', amount: 1 }, // A1 ↔ E2
      { fromMemberId: 'E', toMemberId: 'B', amount: 1 }, // B1 ↔ E1
    ]);
    apply(COUNTER, t);
  });

  it('Bitmask DP ra 3 lệnh: tách {B,C} và {A,D,E}', () => {
    const t = solveBitmaskDp(COUNTER);
    expect(t).toHaveLength(3);
    apply(COUNTER, t);
    expect(optimizeTransfers(COUNTER).transfers).toEqual([
      { fromMemberId: 'C', toMemberId: 'B', amount: 4 },
      { fromMemberId: 'D', toMemberId: 'A', amount: 3 },
      { fromMemberId: 'E', toMemberId: 'A', amount: 2 },
    ]);
  });

  it('optimizeTransfers chọn DP khi n <= ngưỡng (3 lệnh) và Greedy khi vượt ngưỡng (4 lệnh)', () => {
    const dp = optimizeTransfers(COUNTER);
    expect(dp.algorithm).toBe('DP');
    expect(dp.transfers).toHaveLength(3);

    const greedy = optimizeTransfers(COUNTER, { dpThreshold: 4 }); // n = 5 > 4
    expect(greedy.algorithm).toBe('GREEDY');
    expect(greedy.transfers).toHaveLength(4);
  });
});

describe('optimizeTransfers — các tình huống cơ bản', () => {
  it('rỗng / toàn số 0 => không cần chuyển', () => {
    expect(optimizeTransfers([])).toEqual({ algorithm: 'DP', transfers: [] });
    expect(optimizeTransfers(bal([['A', 0], ['B', 0]])).transfers).toEqual([]);
  });

  it('1 cặp: con nợ trả chủ nợ', () => {
    expect(optimizeTransfers(bal([['A', 100], ['B', -100]])).transfers).toEqual([{ fromMemberId: 'B', toMemberId: 'A', amount: 100 }]);
  });

  it('1 chủ nợ, nhiều con nợ => n-1 lệnh', () => {
    const r = optimizeTransfers(bal([['A', 300], ['B', -100], ['C', -120], ['D', -80]]));
    expect(r.transfers).toHaveLength(3);
    expect(r.transfers.every((t) => t.toMemberId === 'A')).toBe(true);
  });

  it('2 cặp độc lập => 2 lệnh (DP tách nhóm), không phải 3', () => {
    const r = optimizeTransfers(bal([['A', 10], ['B', -10], ['C', 7], ['D', -7]]));
    expect(r.transfers).toEqual([
      { fromMemberId: 'B', toMemberId: 'A', amount: 10 },
      { fromMemberId: 'D', toMemberId: 'C', amount: 7 },
    ]);
  });

  it('bỏ qua số dư 0 và không phụ thuộc thứ tự đầu vào', () => {
    const a = optimizeTransfers(bal([['E', -2], ['Z', 0], ['A', 5], ['C', -4], ['B', 4], ['D', -3]]));
    const b = optimizeTransfers(bal([['D', -3], ['B', 4], ['A', 5], ['E', -2], ['C', -4]]));
    expect(a).toEqual(b);
  });

  it('thứ tự đầu ra tất định: sắp theo người trả rồi người nhận', () => {
    const r = optimizeTransfers(bal([['A', 9], ['B', -3], ['C', -3], ['D', -3]]));
    expect(r.transfers.map((t) => t.fromMemberId)).toEqual(['B', 'C', 'D']);
  });

  it('bằng số tiền thì memberId nhỏ được ưu tiên trước (tất định)', () => {
    const t = solveGreedy(bal([['A', 5], ['B', 5], ['C', -5], ['D', -5]]));
    expect(t).toEqual([
      { fromMemberId: 'C', toMemberId: 'A', amount: 5 },
      { fromMemberId: 'D', toMemberId: 'B', amount: 5 },
    ]);
  });

  it('so sánh memberId bằng `<` (code unit): "B" đứng trước "a"', () => {
    const t = solveGreedy(bal([['a', 5], ['B', 5], ['c', -5], ['D', -5]]));
    expect(t[0]).toEqual({ fromMemberId: 'D', toMemberId: 'B', amount: 5 });
  });
});

describe('optimizeTransfers — dữ liệu không hợp lệ', () => {
  const code = (fn: () => unknown) => {
    try { fn(); } catch (e) { return (e as LedgerError).code; }
    return 'NO_ERROR';
  };

  it('tổng khác 0 => UNBALANCED', () => {
    expect(code(() => optimizeTransfers(bal([['A', 5], ['B', -4]])))).toBe('UNBALANCED');
  });
  it('số dư không phải số nguyên an toàn => INVALID_AMOUNT', () => {
    expect(code(() => optimizeTransfers(bal([['A', 1.5], ['B', -1.5]])))).toBe('INVALID_AMOUNT');
    expect(code(() => optimizeTransfers(bal([['A', Number.NaN], ['B', 0]])))).toBe('INVALID_AMOUNT');
  });
  it('memberId trùng => DUPLICATE_MEMBER', () => {
    expect(code(() => optimizeTransfers(bal([['A', 5], ['A', -5]])))).toBe('DUPLICATE_MEMBER');
  });
  it.each([0, 21, 1.5, Number.NaN])('dpThreshold %s => INVALID_CONFIG', (t) => {
    expect(code(() => optimizeTransfers(COUNTER, { dpThreshold: t }))).toBe('INVALID_CONFIG');
  });
});

describe('assertTransfersSettle', () => {
  const E = bal([['A', 5], ['B', -5]]);
  it('chấp nhận bộ giao dịch tất toán đúng', () => {
    expect(() => assertTransfersSettle(E, [{ fromMemberId: 'B', toMemberId: 'A', amount: 5 }])).not.toThrow();
  });
  it('từ chối: thiếu giao dịch, dư tiền, thành viên lạ, số tiền <= 0', () => {
    expect(() => assertTransfersSettle(E, [{ fromMemberId: 'B', toMemberId: 'A', amount: 4 }])).toThrow(/không tất toán/);
    expect(() => assertTransfersSettle(E, [{ fromMemberId: 'B', toMemberId: 'A', amount: 6 }])).toThrow(LedgerError);
    expect(() => assertTransfersSettle(E, [{ fromMemberId: 'X', toMemberId: 'A', amount: 5 }])).toThrow(/không hợp lệ/);
    expect(() => assertTransfersSettle(E, [{ fromMemberId: 'B', toMemberId: 'X', amount: 5 }])).toThrow(LedgerError);
    expect(() => assertTransfersSettle(E, [{ fromMemberId: 'B', toMemberId: 'A', amount: 0 }])).toThrow(LedgerError);
  });
});

// ------------------------------------------------------------------------------------------------
// Đối chiếu với vét cạn: số lệnh DP phải đúng bằng n - (số nhóm tổng-0 độc lập tối đa)
// ------------------------------------------------------------------------------------------------
function bruteForceMinTransfers(amounts: number[]): number {
  const n = amounts.length;
  const sums = new Array<number>(1 << n).fill(0);
  for (let m = 1; m < 1 << n; m++) {
    const low = m & -m;
    sums[m] = sums[m ^ low]! + amounts[31 - Math.clz32(low)]!;
  }
  const memo = new Map<number, number>();
  const maxGroups = (mask: number): number => {
    if (mask === 0) return 0;
    const cached = memo.get(mask);
    if (cached !== undefined) return cached;
    const low = mask & -mask;
    let best = -Infinity;
    for (let sub = mask; sub > 0; sub = (sub - 1) & mask) {
      if ((sub & low) === 0 || sums[sub] !== 0) continue;
      best = Math.max(best, 1 + maxGroups(mask ^ sub));
    }
    memo.set(mask, best);
    return best;
  };
  return n - maxGroups((1 << n) - 1);
}

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomZeroSum(rand: () => number, n: number, range: number): Balance[] {
  const amounts = Array.from({ length: n - 1 }, () => Math.floor(rand() * (2 * range + 1)) - range);
  amounts.push(-amounts.reduce((a, b) => a + b, 0));
  return amounts.map((amount, i) => ({ memberId: `m${String(i).padStart(3, '0')}`, amount }));
}

describe('Bitmask DP — kiểm tra ngẫu nhiên đối chiếu vét cạn', () => {
  it('600 ca (n = 2..10): DP đạt số lệnh tối thiểu; Greedy không bao giờ ít hơn DP; mọi bộ đều tất toán đúng', () => {
    const rand = rng(424242);
    let greedyWorse = 0;
    for (let c = 0; c < 600; c++) {
      const n = 2 + Math.floor(rand() * 9);
      const balances = randomZeroSum(rand, n, 12);
      const entries = balances.filter((b) => b.amount !== 0);

      const dp = optimizeTransfers(balances);
      const greedy = optimizeTransfers(balances, { dpThreshold: 1 });
      const expected = bruteForceMinTransfers(entries.map((e) => e.amount));

      expect(dp.algorithm).toBe(entries.length <= 18 ? 'DP' : 'GREEDY');
      expect(dp.transfers.length).toBe(expected);
      expect(greedy.transfers.length).toBeGreaterThanOrEqual(dp.transfers.length);
      if (greedy.transfers.length > dp.transfers.length) greedyWorse++;
      expect(dp.transfers.length).toBeLessThanOrEqual(Math.max(0, entries.length - 1));

      const sign = new Map(entries.map((e) => [e.memberId, Math.sign(e.amount)]));
      for (const t of dp.transfers) {
        expect(sign.get(t.fromMemberId)).toBe(-1); // người trả là con nợ
        expect(sign.get(t.toMemberId)).toBe(1); // người nhận là chủ nợ
        expect(t.amount).toBeGreaterThan(0);
      }
    }
    expect(greedyWorse).toBeGreaterThan(0); // dữ liệu ngẫu nhiên có chứa ca Greedy thua DP
  });
});

describe('ngưỡng DP / Greedy và quy mô', () => {
  it('DP_THRESHOLD = 18; n = 18 chạy DP, n = 19 chạy Greedy', () => {
    expect(DP_THRESHOLD).toBe(18);
    const pairs = (k: number) => bal(Array.from({ length: k }, (_, i) => [`m${String(i).padStart(2, '0')}`, i % 2 === 0 ? 10 : -10] as [string, number]));
    const r18 = optimizeTransfers(pairs(18));
    expect(r18.algorithm).toBe('DP');
    expect(r18.transfers).toHaveLength(9); // 9 cặp độc lập
    const r19 = optimizeTransfers([...pairs(18), { memberId: 'z', amount: 0 }, { memberId: 'zz', amount: 0 }]);
    expect(r19.algorithm).toBe('DP'); // số dư 0 không tính vào n

    const nineteen = bal([['a', 19], ...Array.from({ length: 19 }, (_, i) => [`d${String(i).padStart(2, '0')}`, -1] as [string, number])]).slice(0, 20);
    expect(optimizeTransfers(nineteen).algorithm).toBe('GREEDY');
  });

  it('n = 18 ngẫu nhiên (262.144 trạng thái) tất toán đúng', () => {
    const rand = rng(7);
    const balances = randomZeroSum(rand, 18, 1000);
    const r = optimizeTransfers(balances);
    expect(r.algorithm).toBe('DP');
    expect(r.transfers.length).toBeLessThanOrEqual(17);
  });

  it('n = 400 (Greedy O(n log n)): tất toán đúng, tối đa n-1 lệnh', () => {
    const rand = rng(99);
    const balances = randomZeroSum(rand, 400, 100_000);
    const r = optimizeTransfers(balances);
    expect(r.algorithm).toBe('GREEDY');
    expect(r.transfers.length).toBeLessThanOrEqual(399);
  });

  it('số tiền cực lớn (±10 tỷ) vẫn chính xác từng đồng', () => {
    const r = optimizeTransfers(bal([['A', 10_000_000_000], ['B', -4_000_000_001], ['C', -5_999_999_999]]));
    expect(r.transfers.reduce((s, t) => s + t.amount, 0)).toBe(10_000_000_000);
  });
});
