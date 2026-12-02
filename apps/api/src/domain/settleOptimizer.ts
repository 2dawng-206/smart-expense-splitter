import { LedgerError } from './ledgerError';

/** n <= ngưỡng: Bitmask DP tối ưu tuyệt đối; n > ngưỡng: Greedy. Hạ xuống 15 nếu CPU máy chủ yếu. */
export const DP_THRESHOLD = 18;
export const MAX_DP_THRESHOLD = 20; // 2^20 trạng thái ~ 9 MB bộ nhớ

/** amount > 0: được nợ (chủ nợ); amount < 0: đang nợ (con nợ). */
export interface Balance {
  memberId: string;
  amount: number;
}

/** Con nợ `fromMemberId` chuyển `amount` cho chủ nợ `toMemberId`. */
export interface Transfer {
  fromMemberId: string;
  toMemberId: string;
  amount: number;
}

export type Algorithm = 'DP' | 'GREEDY';
export interface OptimizeResult {
  algorithm: Algorithm;
  transfers: Transfer[];
}

const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------------------------
// Heap tối đa (số tiền lớn trước; bằng nhau thì memberId nhỏ trước => kết quả tất định)
// ---------------------------------------------------------------------------------------------
const higher = (a: Balance, b: Balance) => a.amount > b.amount || (a.amount === b.amount && a.memberId < b.memberId);

class MaxHeap {
  private readonly items: Balance[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: Balance): void {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!higher(items[i]!, items[parent]!)) break;
      [items[i], items[parent]] = [items[parent]!, items[i]!];
      i = parent;
    }
  }

  /** Chỉ gọi khi size > 0. */
  pop(): Balance {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let best = i;
        if (l < items.length && higher(items[l]!, items[best]!)) best = l;
        if (r < items.length && higher(items[r]!, items[best]!)) best = r;
        if (best === i) break;
        [items[i], items[best]] = [items[best]!, items[i]!];
        i = best;
      }
    }
    return top;
  }
}

/**
 * GREEDY O(n log n): lặp lại — ghép chủ nợ lớn nhất với con nợ lớn nhất, chuyển min(hai bên),
 * phần còn dư của bên lớn hơn quay lại heap. Nhanh nhưng KHÔNG đảm bảo ít giao dịch nhất.
 */
export function solveGreedy(entries: readonly Balance[]): Transfer[] {
  const creditors = new MaxHeap();
  const debtors = new MaxHeap();
  for (const e of entries) {
    if (e.amount > 0) creditors.push(e);
    else debtors.push({ memberId: e.memberId, amount: -e.amount });
  }

  const transfers: Transfer[] = [];
  while (creditors.size > 0 && debtors.size > 0) {
    const c = creditors.pop();
    const d = debtors.pop();
    const amount = Math.min(c.amount, d.amount);
    transfers.push({ fromMemberId: d.memberId, toMemberId: c.memberId, amount });
    if (c.amount > amount) creditors.push({ memberId: c.memberId, amount: c.amount - amount });
    if (d.amount > amount) debtors.push({ memberId: d.memberId, amount: d.amount - amount });
  }
  return transfers;
}

/**
 * BITMASK DP O(n · 2^n) — tối ưu số giao dịch.
 *
 * Ý tưởng: mỗi nhóm con "độc lập" (tổng = 0) cần (kích thước − 1) giao dịch, nên
 *   số giao dịch tối thiểu = n − (số nhóm độc lập tối đa).
 * Số nhóm tối đa = số "tiền tố có tổng 0" tối đa của một cách xếp thứ tự các phần tử:
 *   dp[mask] = max_{i ∈ mask} dp[mask ^ (1<<i)] + (sum[mask] === 0 ? 1 : 0)
 * (duyệt i trong mask nên O(n · 2^n), KHÔNG phải duyệt tập con lồng nhau O(3^n)).
 * Truy vết: parent[mask] = i đạt max; lần ngược từ fullMask về 0, đảo thứ tự, cộng dồn số dư —
 * mỗi lần tổng chạy bằng 0 thì chốt một nhóm, rồi ghép Greedy trong từng nhóm.
 * (Nhóm tối thiểu không có tập con tổng 0 nên Greedy trong nhóm cho đúng k − 1 giao dịch.)
 */
export function solveBitmaskDp(entries: readonly Balance[]): Transfer[] {
  const n = entries.length;
  const size = 1 << n;
  const full = size - 1;
  const sum = new Float64Array(size); // tổng số nguyên an toàn nên Float64 chính xác
  const dp = new Int8Array(size);
  const parent = new Int8Array(size);

  for (let mask = 1; mask <= full; mask++) {
    const low = mask & -mask;
    sum[mask] = sum[mask ^ low]! + entries[31 - Math.clz32(low)]!.amount;

    let best = -1;
    let bestIndex = -1;
    for (let i = 0; i < n; i++) {
      if ((mask & (1 << i)) === 0) continue;
      const value = dp[mask ^ (1 << i)]!;
      if (value > best) {
        best = value;
        bestIndex = i;
      }
    }
    dp[mask] = best + (sum[mask] === 0 ? 1 : 0);
    parent[mask] = bestIndex;
  }

  const order: number[] = [];
  for (let mask = full; mask !== 0; mask ^= 1 << parent[mask]!) order.push(parent[mask]!);
  order.reverse();

  const groups: Balance[][] = [];
  let current: Balance[] = [];
  let running = 0;
  for (const index of order) {
    const entry = entries[index]!;
    current.push(entry);
    running += entry.amount;
    if (running === 0) {
      groups.push(current);
      current = [];
    }
  }
  return groups.flatMap((g) => solveGreedy(g));
}

/** Kiểm chứng: áp dụng mọi giao dịch thì ai cũng về 0, số tiền > 0, các bên đều nằm trong danh sách. */
export function assertTransfersSettle(entries: readonly Balance[], transfers: readonly Transfer[]): void {
  const remaining = new Map(entries.map((e) => [e.memberId, e.amount]));
  for (const t of transfers) {
    const from = remaining.get(t.fromMemberId);
    const to = remaining.get(t.toMemberId);
    if (from === undefined || to === undefined || !(t.amount > 0)) {
      throw new LedgerError('UNSETTLED', 'Giao dịch gợi ý không hợp lệ');
    }
    remaining.set(t.fromMemberId, from + t.amount);
    remaining.set(t.toMemberId, to - t.amount);
  }
  for (const v of remaining.values()) {
    if (v !== 0) throw new LedgerError('UNSETTLED', 'Các giao dịch gợi ý không tất toán hết số dư');
  }
}

/** Điểm vào: lọc số dư 0, sắp xếp theo memberId (`<`), chọn DP hoặc Greedy theo ngưỡng. */
export function optimizeTransfers(balances: readonly Balance[], options: { dpThreshold?: number } = {}): OptimizeResult {
  const dpThreshold = options.dpThreshold ?? DP_THRESHOLD;
  if (!Number.isInteger(dpThreshold) || dpThreshold < 1 || dpThreshold > MAX_DP_THRESHOLD) {
    throw new LedgerError('INVALID_CONFIG', `dpThreshold phải là số nguyên từ 1 đến ${MAX_DP_THRESHOLD}`);
  }

  const sorted = [...balances].sort((a, b) => cmpId(a.memberId, b.memberId));
  let total = 0;
  sorted.forEach((b, i) => {
    if (!Number.isSafeInteger(b.amount)) throw new LedgerError('INVALID_AMOUNT', `Số dư không hợp lệ (${b.memberId})`);
    if (i > 0 && sorted[i - 1]!.memberId === b.memberId) throw new LedgerError('DUPLICATE_MEMBER', `memberId bị trùng: ${b.memberId}`);
    total += b.amount;
  });
  if (total !== 0) throw new LedgerError('UNBALANCED', `Tổng số dư phải bằng 0 nhưng đang là ${total}`);

  const entries = sorted.filter((b) => b.amount !== 0);
  const algorithm: Algorithm = entries.length <= dpThreshold ? 'DP' : 'GREEDY';
  const raw = algorithm === 'DP' ? solveBitmaskDp(entries) : solveGreedy(entries);
  assertTransfersSettle(entries, raw);

  const transfers = [...raw].sort((a, b) => cmpId(a.fromMemberId, b.fromMemberId) || cmpId(a.toMemberId, b.toMemberId));
  return { algorithm, transfers };
}
