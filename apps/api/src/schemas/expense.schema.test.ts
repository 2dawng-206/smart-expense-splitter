import { describe, expect, it } from 'vitest';
import { expenseInputSchema, expenseListQuery, versionBody, versionQuery } from './expense.schema';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const RECEIPT = 'https://res.cloudinary.com/democloud/image/upload/v1/smart-expense-splitter/receipts/3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b.jpg';

const equal = (over: Record<string, unknown> = {}) => ({
  title: 'Ăn tối', totalAmount: 300_000, paidByMemberId: A, splitType: 'EQUAL', splits: [{ memberId: A }, { memberId: B }], ...over,
});
const ok = (v: unknown) => expenseInputSchema.safeParse(v).success;

describe('expenseInputSchema', () => {
  it('EQUAL / SHARE / EXACT hợp lệ', () => {
    expect(ok(equal())).toBe(true);
    expect(ok(equal({ splitType: 'SHARE', splits: [{ memberId: A, weight: 1 }, { memberId: B, weight: 1000 }] }))).toBe(true);
    expect(ok(equal({ splitType: 'EXACT', splits: [{ memberId: A, amount: 0 }, { memberId: B, amount: 300_000 }] }))).toBe(true);
  });

  it.each([0, -1, 1.5, 10_000_000_001, Number.NaN, '100'])('totalAmount %s bị từ chối', (t) => {
    expect(ok(equal({ totalAmount: t }))).toBe(false);
  });
  it('totalAmount biên 1 và 10 tỷ hợp lệ', () => {
    expect(ok(equal({ totalAmount: 1 }))).toBe(true);
    expect(ok(equal({ totalAmount: 10_000_000_000 }))).toBe(true);
  });

  it('splits rỗng bị từ chối', () => expect(ok(equal({ splits: [] }))).toBe(false));
  it('memberId trùng trong splits bị từ chối', () => {
    expect(ok(equal({ splits: [{ memberId: A }, { memberId: A }] }))).toBe(false);
  });
  it('memberId không phải UUID bị từ chối', () => {
    expect(ok(equal({ paidByMemberId: 'abc' }))).toBe(false);
    expect(ok(equal({ splits: [{ memberId: 'abc' }] }))).toBe(false);
  });

  it.each([0, 1001, 1.5, -2])('SHARE weight %s bị từ chối', (weight) => {
    expect(ok(equal({ splitType: 'SHARE', splits: [{ memberId: A, weight }] }))).toBe(false);
  });
  it('SHARE thiếu weight / EXACT thiếu amount bị từ chối', () => {
    expect(ok(equal({ splitType: 'SHARE' }))).toBe(false);
    expect(ok(equal({ splitType: 'EXACT' }))).toBe(false);
  });
  it.each([-1, 1.2, 10_000_000_001])('EXACT amount %s bị từ chối', (amount) => {
    expect(ok(equal({ splitType: 'EXACT', splits: [{ memberId: A, amount }] }))).toBe(false);
  });

  it('splitType lạ hoặc thiếu bị từ chối', () => {
    expect(ok(equal({ splitType: 'PERCENT' }))).toBe(false);
    expect(ok(equal({ splitType: undefined }))).toBe(false);
  });

  it('title trống / quá dài bị từ chối, được trim', () => {
    expect(ok(equal({ title: '   ' }))).toBe(false);
    expect(ok(equal({ title: 'x'.repeat(201) }))).toBe(false);
    expect(expenseInputSchema.parse(equal({ title: '  Cà phê ' })).title).toBe('Cà phê');
  });

  it('quá 200 người trong splits bị từ chối', () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ memberId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
    expect(ok(equal({ splits: many }))).toBe(false);
  });

  it('receiptImageUrl: chỉ nhận URL ảnh do hệ thống upload (hoặc null / bỏ trống)', () => {
    expect(ok(equal({ receiptImageUrl: RECEIPT }))).toBe(true);
    expect(ok(equal({ receiptImageUrl: null }))).toBe(true);
    expect(ok(equal({ receiptImageUrl: 'https://evil.com/pixel.gif' }))).toBe(false);
  });

  it('bỏ qua field thừa (vd version, createdByUserId) — không cho client ghi đè', () => {
    const parsed = expenseInputSchema.parse(equal({ version: 3, createdByUserId: C, deletedAt: 'x' }));
    expect(parsed).not.toHaveProperty('version');
    expect(parsed).not.toHaveProperty('createdByUserId');
  });
});

describe('version & list query', () => {
  it('version phải là số nguyên >= 1', () => {
    expect(versionBody.safeParse({ version: 1 }).success).toBe(true);
    expect(versionBody.safeParse({ version: 0 }).success).toBe(false);
    expect(versionBody.safeParse({}).success).toBe(false);
    expect(versionQuery.parse({ version: '7' }).version).toBe(7);
    expect(versionQuery.safeParse({ version: 'abc' }).success).toBe(false);
  });
  it('limit mặc định 50, tối đa 100', () => {
    expect(expenseListQuery.parse({}).limit).toBe(50);
    expect(expenseListQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(expenseListQuery.safeParse({ cursor: 'nope' }).success).toBe(false);
  });
});
