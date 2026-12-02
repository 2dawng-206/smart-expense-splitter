import { type SplitResult, assertSplitSum, assertValidTotal, splitByWeights } from './splitByWeights';
import { SplitError } from './splitError';

export type SplitSpec =
  | { splitType: 'EQUAL'; splits: { memberId: string }[] }
  | { splitType: 'SHARE'; splits: { memberId: string; weight: number }[] }
  | { splitType: 'EXACT'; splits: { memberId: string; amount: number }[] };

/** Dòng sẽ ghi vào expense_splits. share_weight = 1 với EQUAL/EXACT. */
export interface SplitRow {
  memberId: string;
  shareWeight: number;
  owedAmount: number;
}

const byMemberId = (a: { memberId: string }, b: { memberId: string }) =>
  a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0;

const toRow = (r: SplitResult): SplitRow => ({ memberId: r.memberId, shareWeight: r.weight, owedAmount: r.owedAmount });

/** Chuyển payload của 3 kiểu chia (EQUAL / SHARE / EXACT) thành các dòng expense_splits đã đảm bảo Σ owed === total. */
export function buildSplits(total: number, spec: SplitSpec): SplitRow[] {
  switch (spec.splitType) {
    case 'EQUAL':
      return splitByWeights(total, spec.splits.map((s) => ({ memberId: s.memberId, weight: 1 }))).map(toRow);

    case 'SHARE':
      return splitByWeights(total, spec.splits).map(toRow);

    case 'EXACT': {
      assertValidTotal(total);
      if (spec.splits.length === 0) throw new SplitError('SPLIT_INVALID', 'Danh sách chia tiền không được rỗng');
      const sorted = [...spec.splits].sort(byMemberId);
      sorted.forEach((s, i) => {
        if (!Number.isSafeInteger(s.amount) || s.amount < 0) {
          throw new SplitError('SPLIT_INVALID', 'Số tiền mỗi người phải là số nguyên >= 0');
        }
        if (i > 0 && sorted[i - 1]!.memberId === s.memberId) {
          throw new SplitError('SPLIT_INVALID', 'Một thành viên xuất hiện nhiều lần trong danh sách chia');
        }
      });
      assertSplitSum(sorted.map((s) => s.amount), total);
      return sorted.map((s) => ({ memberId: s.memberId, shareWeight: 1, owedAmount: s.amount }));
    }
  }
}
