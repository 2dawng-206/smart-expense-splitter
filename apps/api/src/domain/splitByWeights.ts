import { SplitError } from './splitError';

/** Trần tiền / trọng số — khớp CHECK constraint DB và Zod. */
export const MAX_TOTAL_VND = 10_000_000_000;
export const MIN_WEIGHT = 1;
export const MAX_WEIGHT = 1_000;

export interface WeightedMember {
  memberId: string;
  weight: number;
}

export interface SplitResult {
  memberId: string;
  weight: number;
  owedAmount: number;
}

export function assertValidTotal(total: number): void {
  if (!Number.isSafeInteger(total) || total < 1 || total > MAX_TOTAL_VND) {
    throw new SplitError('SPLIT_INVALID', `Tổng tiền phải là số nguyên từ 1 đến ${MAX_TOTAL_VND}`);
  }
}

/** Bất biến: tổng phần phải trả === tổng hóa đơn. Tách riêng để test được nhánh lỗi. */
export function assertSplitSum(owedAmounts: readonly number[], total: number): void {
  const sum = owedAmounts.reduce((acc, v) => acc + v, 0);
  if (sum !== total) {
    throw new SplitError('SPLIT_SUM_MISMATCH', `Tổng các phần (${sum}) khác tổng hóa đơn (${total})`);
  }
}

/**
 * Chia `total` (VND, số nguyên) theo trọng số, KHÔNG sai lệch 1 đồng.
 *
 * 1. Sắp xếp theo memberId bằng toán tử `<` (so sánh code unit, tất định trên mọi máy/locale;
 *    KHÔNG dùng localeCompare vì kết quả phụ thuộc ICU/locale).
 * 2. Phần cơ bản = floor(total * weight / totalWeight).
 * 3. Phần dư r = total - Σ phần cơ bản (luôn 0 <= r < n) => +1 đồng cho r người ĐẦU danh sách đã sắp xếp.
 * 4. assert Σ owed === total.
 *
 * An toàn số học: total <= 1e10 và weight <= 1000 => tích <= 1e13 < 2^53, nên mọi phép tính đều chính xác.
 * Ta dùng (tích - tích % Σw) / Σw (chia hết nên chính xác) — bằng đúng Math.floor(tích / Σw) nhưng
 * không phụ thuộc sai số dấu phẩy động.
 */
export function splitByWeights(total: number, members: readonly WeightedMember[]): SplitResult[] {
  assertValidTotal(total);
  if (members.length === 0) {
    throw new SplitError('SPLIT_INVALID', 'Danh sách chia tiền không được rỗng');
  }

  const sorted = [...members].sort((a, b) => (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0));

  let totalWeight = 0;
  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i]!;
    if (!Number.isInteger(m.weight) || m.weight < MIN_WEIGHT || m.weight > MAX_WEIGHT) {
      throw new SplitError('SPLIT_INVALID', `Trọng số phải là số nguyên từ ${MIN_WEIGHT} đến ${MAX_WEIGHT}`);
    }
    if (i > 0 && sorted[i - 1]!.memberId === m.memberId) {
      throw new SplitError('SPLIT_INVALID', 'Một thành viên xuất hiện nhiều lần trong danh sách chia');
    }
    totalWeight += m.weight;
  }

  const base = sorted.map((m) => {
    const product = total * m.weight;
    return (product - (product % totalWeight)) / totalWeight; // = Math.floor(product / totalWeight), chính xác
  });
  const remainder = total - base.reduce((acc, v) => acc + v, 0);

  const result = sorted.map((m, i) => ({
    memberId: m.memberId,
    weight: m.weight,
    owedAmount: base[i]! + (i < remainder ? 1 : 0),
  }));

  assertSplitSum(
    result.map((r) => r.owedAmount),
    total,
  );
  return result;
}
