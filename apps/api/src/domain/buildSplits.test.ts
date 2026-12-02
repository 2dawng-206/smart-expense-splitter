import { describe, expect, it } from 'vitest';
import { buildSplits } from './buildSplits';
import { SplitError } from './splitError';

describe('buildSplits', () => {
  it('EQUAL: weight = 1, chia dư vào người đầu theo memberId', () => {
    expect(buildSplits(100, { splitType: 'EQUAL', splits: [{ memberId: 'c' }, { memberId: 'a' }, { memberId: 'b' }] })).toEqual([
      { memberId: 'a', shareWeight: 1, owedAmount: 34 },
      { memberId: 'b', shareWeight: 1, owedAmount: 33 },
      { memberId: 'c', shareWeight: 1, owedAmount: 33 },
    ]);
  });

  it('EQUAL: danh sách rỗng bị từ chối', () => {
    expect(() => buildSplits(100, { splitType: 'EQUAL', splits: [] })).toThrow(SplitError);
  });

  it('SHARE: giữ nguyên trọng số người dùng nhập', () => {
    expect(
      buildSplits(100, {
        splitType: 'SHARE',
        splits: [{ memberId: 'a', weight: 1 }, { memberId: 'b', weight: 3 }],
      }),
    ).toEqual([
      { memberId: 'a', shareWeight: 1, owedAmount: 25 },
      { memberId: 'b', shareWeight: 3, owedAmount: 75 },
    ]);
  });

  it('SHARE: trọng số sai bị từ chối', () => {
    expect(() => buildSplits(100, { splitType: 'SHARE', splits: [{ memberId: 'a', weight: 0 }] })).toThrow(SplitError);
  });

  describe('EXACT', () => {
    const exact = (total: number, splits: { memberId: string; amount: number }[]) => () =>
      buildSplits(total, { splitType: 'EXACT', splits });

    it('tổng khớp: giữ nguyên số tiền, shareWeight = 1, sắp xếp theo memberId', () => {
      expect(
        buildSplits(100, { splitType: 'EXACT', splits: [{ memberId: 'b', amount: 70 }, { memberId: 'a', amount: 30 }] }),
      ).toEqual([
        { memberId: 'a', shareWeight: 1, owedAmount: 30 },
        { memberId: 'b', shareWeight: 1, owedAmount: 70 },
      ]);
    });

    it('cho phép phần 0 đồng', () => {
      expect(buildSplits(50, { splitType: 'EXACT', splits: [{ memberId: 'a', amount: 0 }, { memberId: 'b', amount: 50 }] })).toHaveLength(2);
    });

    it('tổng lệch 1 đồng => SPLIT_SUM_MISMATCH', () => {
      expect(exact(100, [{ memberId: 'a', amount: 50 }, { memberId: 'b', amount: 49 }])).toThrow(/khác tổng hóa đơn/);
      expect(exact(100, [{ memberId: 'a', amount: 50 }, { memberId: 'b', amount: 51 }])).toThrow(SplitError);
    });

    it.each([-1, 1.5, Number.NaN, 2 ** 53])('số tiền %s bị từ chối', (amount) => {
      expect(exact(100, [{ memberId: 'a', amount }, { memberId: 'b', amount: 100 }])).toThrow(SplitError);
    });

    it('memberId trùng bị từ chối', () => {
      expect(exact(100, [{ memberId: 'a', amount: 50 }, { memberId: 'a', amount: 50 }])).toThrow(/nhiều lần/);
    });

    it('danh sách rỗng bị từ chối', () => {
      expect(exact(100, [])).toThrow(/không được rỗng/);
    });

    it('tổng hóa đơn ngoài khoảng bị từ chối', () => {
      expect(exact(0, [{ memberId: 'a', amount: 0 }])).toThrow(SplitError);
      expect(exact(10_000_000_001, [{ memberId: 'a', amount: 10_000_000_001 }])).toThrow(SplitError);
    });
  });
});
