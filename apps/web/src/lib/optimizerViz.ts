import type { BalanceMember, SuggestedTransfer } from './types';

export interface Entry {
  id: string;
  name: string;
  amount: number;
}
export interface VizTransfer {
  from: string;
  to: string;
  amount: number;
}
export interface VizGroup {
  members: Entry[];
  transfers: SuggestedTransfer[];
}
export interface Analysis {
  /** Số người còn số dư khác 0 */
  n: number;
  groups: VizGroup[];
  /** Số lệnh của phương án server đã chọn */
  optimalCount: number;
  /** Số lệnh nếu chỉ dùng Greedy */
  greedyCount: number;
  /** Số trạng thái mà Bitmask DP phải xét: 2^n */
  states: number;
}

/**
 * Greedy (bản sao thuật toán server): ghép chủ nợ lớn nhất với con nợ lớn nhất; bằng nhau thì memberId nhỏ trước.
 * Dùng để minh họa "vì sao Greedy chưa chắc tối ưu". n nhỏ nên mỗi bước sắp xếp lại cho đơn giản.
 */
export function greedyTransfers(entries: readonly Entry[]): VizTransfer[] {
  const order = (a: Entry, b: Entry) => b.amount - a.amount || (a.id < b.id ? -1 : 1);
  let creditors = entries.filter((e) => e.amount > 0).map((e) => ({ ...e }));
  let debtors = entries.filter((e) => e.amount < 0).map((e) => ({ ...e, amount: -e.amount }));
  const out: VizTransfer[] = [];
  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(order);
    debtors.sort(order);
    const c = creditors[0]!;
    const d = debtors[0]!;
    const amount = Math.min(c.amount, d.amount);
    out.push({ from: d.id, to: c.id, amount });
    c.amount -= amount;
    d.amount -= amount;
    creditors = creditors.filter((e) => e.amount > 0);
    debtors = debtors.filter((e) => e.amount > 0);
  }
  return out;
}

/**
 * Giải thích kết quả tối ưu: các giao dịch server trả về tạo thành những "nhóm độc lập" (thành phần liên thông).
 * Mỗi nhóm k người có tổng số dư 0 và cần đúng k-1 giao dịch => tổng lệnh = n - số nhóm.
 */
export function analyzeOptimization(members: readonly BalanceMember[], transfers: readonly SuggestedTransfer[]): Analysis {
  const entries: Entry[] = members.filter((m) => m.effectiveNet !== 0).map((m) => ({ id: m.memberId, name: m.displayName, amount: m.effectiveNet }));

  // union-find trên đồ thị giao dịch
  const parent = new Map(entries.map((e) => [e.id, e.id]));
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    return p === x ? x : (parent.set(x, find(p)), parent.get(x)!);
  };
  for (const t of transfers) parent.set(find(t.from.memberId), find(t.to.memberId));

  const groups = new Map<string, VizGroup>();
  for (const e of entries) {
    const root = find(e.id);
    if (!groups.has(root)) groups.set(root, { members: [], transfers: [] });
    groups.get(root)!.members.push(e);
  }
  for (const t of transfers) groups.get(find(t.from.memberId))?.transfers.push(t);

  return {
    n: entries.length,
    groups: [...groups.values()],
    optimalCount: transfers.length,
    greedyCount: greedyTransfers(entries).length,
    states: 2 ** entries.length,
  };
}

/** Ví dụ phản chứng dùng trong phần giải thích: Greedy 4 lệnh, DP 3 lệnh. */
export const COUNTEREXAMPLE: Entry[] = [
  { id: 'A', name: 'A', amount: 5 },
  { id: 'B', name: 'B', amount: 4 },
  { id: 'C', name: 'C', amount: -4 },
  { id: 'D', name: 'D', amount: -3 },
  { id: 'E', name: 'E', amount: -2 },
];
