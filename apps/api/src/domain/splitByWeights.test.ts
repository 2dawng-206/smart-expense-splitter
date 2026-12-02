import { describe, expect, it } from 'vitest';
import { MAX_TOTAL_VND, assertSplitSum, assertValidTotal, splitByWeights } from './splitByWeights';
import { SplitError } from './splitError';

const equal = (...ids: string[]) => ids.map((memberId) => ({ memberId, weight: 1 }));
const owed = (total: number, members: { memberId: string; weight: number }[]) =>
  splitByWeights(total, members).map((r) => r.owedAmount);

describe('splitByWeights — chia dư', () => {
  it('100 chia 3 người đều: 34/33/33 (người đầu danh sách nhận phần dư)', () => {
    expect(owed(100, equal('a', 'b', 'c'))).toEqual([34, 33, 33]);
  });

  it('10 chia 3 => 4/3/3', () => {
    expect(owed(10, equal('a', 'b', 'c'))).toEqual([4, 3, 3]);
  });

  it('dư 2 đồng => 2 người đầu mỗi người +1', () => {
    expect(owed(2, equal('a', 'b', 'c'))).toEqual([1, 1, 0]);
    expect(owed(11, equal('a', 'b', 'c'))).toEqual([4, 4, 3]);
  });

  it('1 đồng chia 3 người => 1/0/0 (phần 0 đồng hợp lệ)', () => {
    expect(owed(1, equal('a', 'b', 'c'))).toEqual([1, 0, 0]);
  });

  it('chia hết thì không có phần dư', () => {
    expect(owed(90, equal('a', 'b', 'c'))).toEqual([30, 30, 30]);
  });

  it('theo trọng số 1:2:3 của 100 => 17/33/50 (phần dư 1 vào người đầu)', () => {
    expect(
      owed(100, [
        { memberId: 'a', weight: 1 },
        { memberId: 'b', weight: 2 },
        { memberId: 'c', weight: 3 },
      ]),
    ).toEqual([17, 33, 50]);
  });

  it('quy tắc "r người đầu +1" tất định: người có phần chia chẵn cũng có thể nhận +1 (lệch tối đa đúng 1 đồng)', () => {
    // 10 đồng, trọng số 2:1:1 => lý tưởng 5 / 2.5 / 2.5, phần dư 1 vào người đầu danh sách => 6 / 2 / 2
    expect(
      owed(10, [
        { memberId: 'a', weight: 2 },
        { memberId: 'b', weight: 1 },
        { memberId: 'c', weight: 1 },
      ]),
    ).toEqual([6, 2, 2]);
  });

  it('1 người duy nhất nhận toàn bộ', () => {
    expect(splitByWeights(123_457, [{ memberId: 'solo', weight: 7 }])).toEqual([
      { memberId: 'solo', weight: 7, owedAmount: 123_457 },
    ]);
  });

  it('trả về kèm weight gốc của từng người', () => {
    const r = splitByWeights(100, [
      { memberId: 'b', weight: 3 },
      { memberId: 'a', weight: 1 },
    ]);
    expect(r.map((x) => [x.memberId, x.weight])).toEqual([['a', 1], ['b', 3]]);
  });
});

describe('splitByWeights — thứ tự tất định', () => {
  it('phần dư đi vào người nhỏ nhất theo memberId, KHÔNG phụ thuộc thứ tự đầu vào', () => {
    const r = splitByWeights(100, equal('c', 'b', 'a'));
    expect(r.map((x) => [x.memberId, x.owedAmount])).toEqual([['a', 34], ['b', 33], ['c', 33]]);
  });

  it('mọi hoán vị đầu vào cho cùng một kết quả', () => {
    const perms = [
      ['w', 'x', 'y', 'z'], ['z', 'y', 'x', 'w'], ['x', 'z', 'w', 'y'], ['y', 'w', 'z', 'x'],
    ];
    const results = perms.map((p) => JSON.stringify(splitByWeights(1_000_003, equal(...p))));
    expect(new Set(results).size).toBe(1);
  });

  it("so sánh bằng toán tử `<` (code unit), không phải localeCompare: 'B' < 'a' < 'c'", () => {
    // localeCompare sẽ cho a, B, c => 'a' nhận phần dư. Toán tử `<` cho B, a, c => 'B' nhận phần dư.
    const r = splitByWeights(100, equal('a', 'B', 'c'));
    expect(r.map((x) => x.memberId)).toEqual(['B', 'a', 'c']);
    expect(r[0]!.owedAmount).toBe(34);
  });

  it('không làm thay đổi mảng đầu vào', () => {
    const input = equal('c', 'a', 'b');
    splitByWeights(100, input);
    expect(input.map((m) => m.memberId)).toEqual(['c', 'a', 'b']);
  });
});

describe('splitByWeights — biên', () => {
  it('tổng tối thiểu 1 đồng', () => {
    expect(owed(1, equal('a'))).toEqual([1]);
  });

  it('tổng tối đa 10 tỷ chia 3 vẫn đúng từng đồng', () => {
    const r = owed(MAX_TOTAL_VND, equal('a', 'b', 'c'));
    expect(r).toEqual([3_333_333_334, 3_333_333_333, 3_333_333_333]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(MAX_TOTAL_VND);
  });

  it('tổng 10 tỷ, 200 người trọng số tối đa 1000 (tích 1e13 vẫn là số nguyên an toàn)', () => {
    const members = Array.from({ length: 200 }, (_, i) => ({ memberId: `m${String(i).padStart(3, '0')}`, weight: 1000 }));
    const r = owed(MAX_TOTAL_VND, members);
    expect(r.every((v) => v === 50_000_000)).toBe(true);
  });

  it('số nguyên tố lớn chia 7 người', () => {
    const total = 9_999_999_967;
    const r = owed(total, equal('a', 'b', 'c', 'd', 'e', 'f', 'g'));
    expect(r.reduce((a, b) => a + b, 0)).toBe(total);
    expect(Math.max(...r) - Math.min(...r)).toBeLessThanOrEqual(1);
  });

  it('trọng số biên 1 và 1000 cùng nhau', () => {
    const r = owed(10_000_000_000, [
      { memberId: 'a', weight: 1 },
      { memberId: 'b', weight: 1000 },
    ]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(10_000_000_000);
    expect(r).toEqual([9_990_010, 9_990_009_990]);
  });
});

describe('splitByWeights — dữ liệu không hợp lệ', () => {
  const bad = (total: number, members: { memberId: string; weight: number }[]) => () => splitByWeights(total, members);

  it.each([0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TOTAL_VND + 1, 2 ** 53])('tổng tiền %s bị từ chối', (t) => {
    expect(bad(t, equal('a'))).toThrow(SplitError);
  });

  it('danh sách rỗng bị từ chối', () => {
    expect(bad(100, [])).toThrow(/không được rỗng/);
  });

  it.each([0, -1, 1001, 2.5, Number.NaN])('trọng số %s bị từ chối', (w) => {
    expect(bad(100, [{ memberId: 'a', weight: w }])).toThrow(SplitError);
  });

  it('memberId trùng bị từ chối', () => {
    expect(bad(100, equal('a', 'b', 'a'))).toThrow(/nhiều lần/);
  });

  it('lỗi mang code SPLIT_INVALID', () => {
    try {
      splitByWeights(0, equal('a'));
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({ name: 'SplitError', code: 'SPLIT_INVALID' });
    }
  });
});

describe('assertSplitSum / assertValidTotal', () => {
  it('đúng tổng thì không ném', () => {
    expect(() => assertSplitSum([30, 70], 100)).not.toThrow();
  });
  it('lệch 1 đồng cũng ném SPLIT_SUM_MISMATCH', () => {
    expect(() => assertSplitSum([30, 69], 100)).toThrow(SplitError);
    expect(() => assertSplitSum([30, 71], 100)).toThrowError(/khác tổng hóa đơn/);
  });
  it('assertValidTotal chấp nhận biên 1 và 10 tỷ', () => {
    expect(() => assertValidTotal(1)).not.toThrow();
    expect(() => assertValidTotal(MAX_TOTAL_VND)).not.toThrow();
  });
});

describe('splitByWeights — kiểm tra ngẫu nhiên đối chiếu BigInt', () => {
  // PRNG tất định (mulberry32) để test lặp lại được
  function rng(seed: number) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('3000 ca: Σ = total, lệch lý tưởng ≤ 1 đồng, số người +1 = phần dư, khớp công thức BigInt', () => {
    const rand = rng(20260101);
    for (let c = 0; c < 3000; c++) {
      const n = 1 + Math.floor(rand() * 12);
      const total = 1 + Math.floor(rand() * MAX_TOTAL_VND);
      const members = Array.from({ length: n }, (_, i) => ({
        memberId: `id-${String(i).padStart(2, '0')}`,
        weight: 1 + Math.floor(rand() * 1000),
      }));
      const result = splitByWeights(total, members);

      const W = members.reduce((a, m) => a + m.weight, 0);
      const floors = result.map((r) => Number((BigInt(total) * BigInt(r.weight)) / BigInt(W)));
      const remainder = total - floors.reduce((a, b) => a + b, 0);

      expect(result.reduce((a, r) => a + r.owedAmount, 0)).toBe(total);
      expect(result.filter((r, i) => r.owedAmount === floors[i]! + 1)).toHaveLength(remainder);
      result.forEach((r, i) => {
        expect(r.owedAmount - floors[i]!).toBe(i < remainder ? 1 : 0);
        expect(Math.abs(r.owedAmount - (total * r.weight) / W)).toBeLessThanOrEqual(1);
      });
    }
  });
});
