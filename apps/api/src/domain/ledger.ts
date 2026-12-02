import { LedgerError } from './ledgerError';

export type SettlementStatusName = 'AWAITING_PROOF' | 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'REJECTED' | 'CANCELLED';

/** Hóa đơn CHƯA xóa (lọc deleted_at IS NULL ở tầng truy vấn). */
export interface LedgerExpense {
  paidByMemberId: string;
  totalAmount: number;
  splits: { memberId: string; owedAmount: number }[];
}

export interface LedgerSettlement {
  payerMemberId: string;
  receiverMemberId: string;
  amount: number;
  status: SettlementStatusName;
}

export interface MemberBalance {
  memberId: string;
  /** Số dư chốt: chỉ trừ các settlement CONFIRMED. >0 = đang được nợ, <0 = đang nợ. */
  net: number;
  /** Số dư "kỳ vọng": net + các settlement PENDING và DISPUTED (KHÔNG tính AWAITING_PROOF). Dùng để gợi ý chuyển tiền. */
  effectiveNet: number;
}

// Settlement ảnh hưởng số dư nào?
const AFFECTS_NET = new Set<SettlementStatusName>(['CONFIRMED']);
const AFFECTS_EFFECTIVE = new Set<SettlementStatusName>(['CONFIRMED', 'PENDING', 'DISPUTED']);

// memberId đã được đảm bảo duy nhất nên không có trường hợp bằng nhau
const byId = (a: string, b: string) => (a < b ? -1 : 1);

/** Bất biến: Σ số dư của mọi thành viên phải bằng 0 (tiền không tự sinh ra / mất đi). */
export function assertZeroSum(balances: ReadonlyMap<string, number>, label: string): void {
  let sum = 0;
  for (const v of balances.values()) sum += v;
  if (sum !== 0) throw new LedgerError('UNBALANCED', `Tổng ${label} phải bằng 0 nhưng đang là ${sum}`);
}

/**
 * Tính số dư KHI ĐỌC từ hóa đơn + settlement (không lưu cột số dư ở DB).
 *
 *   net(m)           = Σ tiền m đã trả  − Σ phần m phải chịu   + settlement CONFIRMED
 *   effective_net(m) = net(m) + settlement PENDING + settlement DISPUTED
 *
 * Settlement payer -> receiver số tiền a: người trả bớt nợ (+a), người nhận bớt được nợ (−a).
 * `memberIds` gồm CẢ thành viên đã ẩn (họ vẫn có số dư). Tham chiếu tới member không có trong danh sách => lỗi.
 */
export function computeBalances(
  memberIds: readonly string[],
  expenses: readonly LedgerExpense[],
  settlements: readonly LedgerSettlement[],
): MemberBalance[] {
  const net = new Map<string, number>();
  const effective = new Map<string, number>();
  for (const id of memberIds) {
    if (net.has(id)) throw new LedgerError('DUPLICATE_MEMBER', `memberId bị trùng: ${id}`);
    net.set(id, 0);
    effective.set(id, 0);
  }

  const add = (map: Map<string, number>, id: string, delta: number) => {
    const current = map.get(id);
    if (current === undefined) throw new LedgerError('UNKNOWN_MEMBER', `Thành viên không thuộc nhóm: ${id}`);
    const next = current + delta;
    if (!Number.isSafeInteger(next)) throw new LedgerError('INVALID_AMOUNT', `Số tiền không hợp lệ hoặc vượt ngưỡng an toàn (${id})`);
    map.set(id, next);
  };

  for (const e of expenses) {
    const owedTotal = e.splits.reduce((acc, s) => acc + s.owedAmount, 0);
    if (owedTotal !== e.totalAmount) {
      throw new LedgerError('EXPENSE_INCONSISTENT', `Hóa đơn có tổng ${e.totalAmount} nhưng các phần chia cộng lại là ${owedTotal}`);
    }
    for (const map of [net, effective]) {
      add(map, e.paidByMemberId, e.totalAmount);
      for (const s of e.splits) add(map, s.memberId, -s.owedAmount);
    }
  }

  for (const s of settlements) {
    const targets = [
      ...(AFFECTS_NET.has(s.status) ? [net] : []),
      ...(AFFECTS_EFFECTIVE.has(s.status) ? [effective] : []),
    ];
    for (const map of targets) {
      add(map, s.payerMemberId, s.amount);
      add(map, s.receiverMemberId, -s.amount);
    }
  }

  assertZeroSum(net, 'net');
  assertZeroSum(effective, 'effective_net');

  return [...memberIds].sort(byId).map((memberId) => ({
    memberId,
    net: net.get(memberId)!,
    effectiveNet: effective.get(memberId)!,
  }));
}
