import { describe, expect, it } from 'vitest';
import { bankBody, createSettlementBody, reasonBody, settlementListQuery, submitProofBody } from './settlement.schema';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const RECEIPT = 'https://res.cloudinary.com/democloud/image/upload/v1/smart-expense-splitter/receipts/3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b.jpg';

describe('createSettlementBody', () => {
  const body = (over: Record<string, unknown> = {}) => ({ payerMemberId: A, receiverMemberId: B, amount: 100000, method: 'QR', ...over });
  it('hợp lệ', () => {
    expect(createSettlementBody.safeParse(body()).success).toBe(true);
    expect(createSettlementBody.safeParse(body({ method: 'CASH', amount: 1 })).success).toBe(true);
    expect(createSettlementBody.safeParse(body({ amount: 10_000_000_000 })).success).toBe(true);
  });
  it.each([0, -1, 1.5, 10_000_000_001, '5'])('amount %s bị từ chối', (amount) => expect(createSettlementBody.safeParse(body({ amount })).success).toBe(false));
  it('method lạ / id sai bị từ chối', () => {
    expect(createSettlementBody.safeParse(body({ method: 'MOMO' })).success).toBe(false);
    expect(createSettlementBody.safeParse(body({ payerMemberId: 'x' })).success).toBe(false);
  });
});

describe('các schema khác', () => {
  it('lý do bắt buộc (>= 3 ký tự, được trim)', () => {
    expect(reasonBody.safeParse({ reason: '  ' }).success).toBe(false);
    expect(reasonBody.safeParse({ reason: 'ab' }).success).toBe(false);
    expect(reasonBody.parse({ reason: '  Chưa thấy tiền  ' }).reason).toBe('Chưa thấy tiền');
    expect(reasonBody.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
  });
  it('proofImageUrl chỉ nhận ảnh do hệ thống upload', () => {
    expect(submitProofBody.safeParse({ proofImageUrl: RECEIPT }).success).toBe(true);
    expect(submitProofBody.safeParse({ proofImageUrl: 'https://evil.com/a.jpg' }).success).toBe(false);
    expect(submitProofBody.safeParse({}).success).toBe(false);
  });
  it('bank: mã ngân hàng viết hoa, số tài khoản 6-19 chữ số', () => {
    expect(bankBody.parse({ bankCode: ' vcb ', bankAccountNumber: ' 0123456789 ' })).toEqual({ bankCode: 'VCB', bankAccountNumber: '0123456789' });
    expect(bankBody.safeParse({ bankCode: 'V', bankAccountNumber: '0123456789' }).success).toBe(false);
    expect(bankBody.safeParse({ bankCode: 'VCB', bankAccountNumber: '12345' }).success).toBe(false);
    expect(bankBody.safeParse({ bankCode: 'VCB', bankAccountNumber: '12a456' }).success).toBe(false);
  });
  it('scope mặc định active', () => {
    expect(settlementListQuery.parse({}).scope).toBe('active');
    expect(settlementListQuery.safeParse({ scope: 'all' }).success).toBe(false);
  });
});
