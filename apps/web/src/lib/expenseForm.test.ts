import { describe, expect, it } from 'vitest';
import { type ExpenseFormState, exactRemaining, formStateFromExpense, initialFormState, parseMoney, previewOwed, validateForm } from './expenseForm';
import type { Expense } from './types';

const base = (over: Partial<ExpenseFormState> = {}): ExpenseFormState => ({ ...initialFormState(['a', 'b', 'c'], 'a'), title: 'Ăn tối', total: '100', ...over });
const rows = (state: ExpenseFormState, patch: Record<string, Partial<ExpenseFormState['rows'][number]>>) =>
  state.rows.map((r) => ({ ...r, ...(patch[r.memberId] ?? {}) }));

describe('parseMoney', () => {
  it.each([['150000', 150000], ['0', 0]])('%s -> %s', (s, n) => expect(parseMoney(s)).toBe(n));
  it.each(['', '1.5', '-3', '1e3', ' 5', '12345678901234'])('"%s" -> null', (s) => expect(parseMoney(s)).toBeNull());
});

describe('previewOwed — xem trước phần chia', () => {
  it('chia đều 100 / 3 => 34/33/33', () => {
    expect([...previewOwed(base())!]).toEqual([['a', 34], ['b', 33], ['c', 33]]);
  });
  it('chỉ tính người được chọn', () => {
    const s = base(); s.rows = rows(s, { c: { included: false } });
    expect([...previewOwed(s)!]).toEqual([['a', 50], ['b', 50]]);
  });
  it('theo tỷ trọng 1:3 của 100 => 25/75', () => {
    const s = base({ splitType: 'SHARE' }); s.rows = rows(s, { b: { weight: '3' }, c: { included: false } });
    expect([...previewOwed(s)!]).toEqual([['a', 25], ['b', 75]]);
  });
  it('EXACT hiển thị đúng số đã nhập', () => {
    const s = base({ splitType: 'EXACT' }); s.rows = rows(s, { a: { amount: '30' }, b: { amount: '70' }, c: { included: false } });
    expect([...previewOwed(s)!]).toEqual([['a', 30], ['b', 70]]);
  });
  it('chưa đủ dữ liệu => null (tổng trống, tỷ trọng sai, không ai được chọn)', () => {
    expect(previewOwed(base({ total: '' }))).toBeNull();
    const w = base({ splitType: 'SHARE' }); w.rows = rows(w, { a: { weight: '0' } });
    expect(previewOwed(w)).toBeNull();
    expect(previewOwed({ ...base(), rows: base().rows.map((r) => ({ ...r, included: false })) })).toBeNull();
  });
});

describe('exactRemaining', () => {
  it('còn lại = tổng - phần đã phân bổ (âm khi vượt)', () => {
    const s = base({ splitType: 'EXACT' }); s.rows = rows(s, { a: { amount: '30' }, b: { amount: '50' } });
    expect(exactRemaining(s)).toBe(20);
    s.rows = rows(s, { c: { amount: '40' } });
    expect(exactRemaining(s)).toBe(-20);
  });
});

describe('validateForm — tạo payload đúng với API', () => {
  it('EQUAL', () => {
    expect(validateForm(base()).payload).toEqual({ title: 'Ăn tối', totalAmount: 100, paidByMemberId: 'a', receiptImageUrl: null, splitType: 'EQUAL', splits: [{ memberId: 'a' }, { memberId: 'b' }, { memberId: 'c' }] });
  });
  it('SHARE gửi weight', () => {
    const s = base({ splitType: 'SHARE' }); s.rows = rows(s, { a: { weight: '2' }, c: { included: false } });
    expect(validateForm(s).payload).toMatchObject({ splitType: 'SHARE', splits: [{ memberId: 'a', weight: 2 }, { memberId: 'b', weight: 1 }] });
  });
  it('EXACT gửi amount khi tổng khớp', () => {
    const s = base({ splitType: 'EXACT' }); s.rows = rows(s, { a: { amount: '60' }, b: { amount: '40' }, c: { included: false } });
    expect(validateForm(s).payload).toMatchObject({ splitType: 'EXACT', splits: [{ memberId: 'a', amount: 60 }, { memberId: 'b', amount: 40 }] });
  });
  it('EXACT lệch tổng 1 đồng bị chặn', () => {
    const s = base({ splitType: 'EXACT' }); s.rows = rows(s, { a: { amount: '60' }, b: { amount: '39' }, c: { included: false } });
    const v = validateForm(s);
    expect(v.payload).toBeNull();
    expect(v.errors.join(' ')).toContain('đúng bằng tổng hóa đơn');
  });
  it('ghi kèm ảnh hóa đơn và trim tiêu đề', () => {
    const v = validateForm(base({ title: '  Cà phê ', receiptImageUrl: 'https://x/y.jpg' }));
    expect(v.payload).toMatchObject({ title: 'Cà phê', receiptImageUrl: 'https://x/y.jpg' });
  });
  it.each([
    ['tiêu đề trống', { title: '  ' }],
    ['tổng bằng 0', { total: '0' }],
    ['tổng vượt 10 tỷ', { total: '10000000001' }],
    ['tổng không phải số', { total: '12a' }],
    ['chưa chọn người trả', { paidBy: '' }],
  ])('%s => không có payload', (_n, over) => {
    const v = validateForm(base(over as Partial<ExpenseFormState>));
    expect(v.payload).toBeNull();
    expect(v.errors.length).toBeGreaterThan(0);
  });
  it('không chọn ai / tỷ trọng sai / thiếu số tiền => lỗi', () => {
    expect(validateForm({ ...base(), rows: base().rows.map((r) => ({ ...r, included: false })) }).payload).toBeNull();
    const w = base({ splitType: 'SHARE' }); w.rows = rows(w, { a: { weight: '1001' } });
    expect(validateForm(w).errors.join(' ')).toContain('Tỷ trọng');
    const e = base({ splitType: 'EXACT' });
    expect(validateForm(e).errors.join(' ')).toContain('Nhập số tiền');
  });
});

describe('formStateFromExpense (sửa hóa đơn)', () => {
  const expense: Expense = {
    id: 'e', title: 'Tiền điện', totalAmount: 90, splitType: 'SHARE', receiptImageUrl: null, version: 4, createdAt: '', updatedAt: '', createdByMe: true, locked: false,
    paidBy: { id: 'b', displayName: 'B', isActive: true },
    splits: [{ memberId: 'a', displayName: 'A', isActive: true, shareWeight: 2, owedAmount: 60 }, { memberId: 'b', displayName: 'B', isActive: true, shareWeight: 1, owedAmount: 30 }],
  };
  it('điền sẵn tiêu đề, tổng, người trả, người được chọn và tỷ trọng', () => {
    const s = formStateFromExpense(expense, ['a', 'b', 'c']);
    expect(s).toMatchObject({ title: 'Tiền điện', total: '90', paidBy: 'b', splitType: 'SHARE' });
    expect(s.rows.map((r) => [r.memberId, r.included, r.weight])).toEqual([['a', true, '2'], ['b', true, '1'], ['c', false, '1']]);
  });
  it('EXACT điền sẵn số tiền', () => {
    const s = formStateFromExpense({ ...expense, splitType: 'EXACT' }, ['a', 'b']);
    expect(s.rows.map((r) => r.amount)).toEqual(['60', '30']);
  });
});
