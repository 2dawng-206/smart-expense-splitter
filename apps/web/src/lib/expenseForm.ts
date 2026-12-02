import { splitByWeights } from './splitByWeights';
import type { Expense, SplitType } from './types';

export const MAX_AMOUNT = 10_000_000_000;

export interface FormRow {
  memberId: string;
  included: boolean;
  weight: string;
  amount: string;
}

export interface ExpenseFormState {
  title: string;
  total: string;
  paidBy: string;
  splitType: SplitType;
  rows: FormRow[];
  receiptImageUrl: string | null;
}

interface Base {
  title: string;
  totalAmount: number;
  paidByMemberId: string;
  receiptImageUrl: string | null;
}
export type ExpensePayload =
  | (Base & { splitType: 'EQUAL'; splits: { memberId: string }[] })
  | (Base & { splitType: 'SHARE'; splits: { memberId: string; weight: number }[] })
  | (Base & { splitType: 'EXACT'; splits: { memberId: string; amount: number }[] });

/** Chỉ nhận chuỗi toàn chữ số (không dấu, không thập phân) => số nguyên, ngược lại null. */
export function parseMoney(s: string): number | null {
  return /^\d{1,11}$/.test(s) ? Number(s) : null;
}

export function initialFormState(activeMemberIds: string[], paidBy: string): ExpenseFormState {
  return {
    title: '',
    total: '',
    paidBy,
    splitType: 'EQUAL',
    rows: activeMemberIds.map((memberId) => ({ memberId, included: true, weight: '1', amount: '' })),
    receiptImageUrl: null,
  };
}

/** Điền sẵn form khi sửa hóa đơn (chỉ gồm thành viên đang active; hóa đơn có người bị ẩn đã bị khóa nên không tới đây). */
export function formStateFromExpense(e: Expense, activeMemberIds: string[]): ExpenseFormState {
  const byId = new Map(e.splits.map((s) => [s.memberId, s]));
  return {
    title: e.title,
    total: String(e.totalAmount),
    paidBy: e.paidBy.id,
    splitType: e.splitType,
    receiptImageUrl: e.receiptImageUrl,
    rows: activeMemberIds.map((memberId) => {
      const s = byId.get(memberId);
      return {
        memberId,
        included: s !== undefined,
        weight: e.splitType === 'SHARE' && s ? String(s.shareWeight) : '1',
        amount: e.splitType === 'EXACT' && s ? String(s.owedAmount) : '',
      };
    }),
  };
}

const parseWeight = (s: string): number | null => {
  const n = /^\d{1,4}$/.test(s) ? Number(s) : null;
  return n !== null && n >= 1 && n <= 1000 ? n : null;
};

/** Phần mỗi người phải chịu để HIỂN THỊ TRƯỚC (null nếu dữ liệu chưa đủ để tính). */
export function previewOwed(state: ExpenseFormState): Map<string, number> | null {
  const included = state.rows.filter((r) => r.included);
  if (included.length === 0) return null;

  if (state.splitType === 'EXACT') {
    return new Map(included.map((r) => [r.memberId, parseMoney(r.amount) ?? 0]));
  }
  const total = parseMoney(state.total);
  if (total === null || total < 1 || total > MAX_AMOUNT) return null;

  const members = included.map((r) => ({ memberId: r.memberId, weight: state.splitType === 'EQUAL' ? 1 : parseWeight(r.weight) }));
  if (members.some((m) => m.weight === null)) return null;
  return new Map(splitByWeights(total, members as { memberId: string; weight: number }[]).map((s) => [s.memberId, s.owedAmount]));
}

/** EXACT: còn bao nhiêu chưa được phân bổ (âm = đã chia vượt tổng). */
export function exactRemaining(state: ExpenseFormState): number {
  const total = parseMoney(state.total) ?? 0;
  const sum = state.rows.filter((r) => r.included).reduce((acc, r) => acc + (parseMoney(r.amount) ?? 0), 0);
  return total - sum;
}

export interface Validation {
  errors: string[];
  payload: ExpensePayload | null;
}

export function validateForm(state: ExpenseFormState): Validation {
  const errors: string[] = [];
  const title = state.title.trim();
  const total = parseMoney(state.total);
  const included = state.rows.filter((r) => r.included);

  if (title.length < 1 || title.length > 200) errors.push('Nhập tiêu đề (tối đa 200 ký tự).');
  if (total === null || total < 1 || total > MAX_AMOUNT) errors.push('Tổng tiền phải là số nguyên từ 1 đến 10.000.000.000 ₫.');
  if (!state.paidBy) errors.push('Chọn người đã trả.');
  if (included.length === 0) errors.push('Chọn ít nhất một người được chia.');

  let splits: ExpensePayload['splits'] | null = null;
  if (included.length > 0) {
    if (state.splitType === 'EQUAL') splits = included.map((r) => ({ memberId: r.memberId }));
    if (state.splitType === 'SHARE') {
      const weights = included.map((r) => parseWeight(r.weight));
      if (weights.some((w) => w === null)) errors.push('Tỷ trọng mỗi người phải là số nguyên từ 1 đến 1000.');
      else splits = included.map((r, i) => ({ memberId: r.memberId, weight: weights[i]! }));
    }
    if (state.splitType === 'EXACT') {
      const amounts = included.map((r) => parseMoney(r.amount));
      if (amounts.some((a) => a === null)) errors.push('Nhập số tiền (số nguyên ≥ 0) cho từng người được chọn.');
      else if (total !== null && exactRemaining(state) !== 0) errors.push('Tổng các phần phải đúng bằng tổng hóa đơn.');
      else splits = included.map((r, i) => ({ memberId: r.memberId, amount: amounts[i]! }));
    }
  }

  if (errors.length > 0 || splits === null || total === null) return { errors, payload: null };
  const base = { title, totalAmount: total, paidByMemberId: state.paidBy, receiptImageUrl: state.receiptImageUrl };
  return { errors, payload: { ...base, splitType: state.splitType, splits } as ExpensePayload };
}
