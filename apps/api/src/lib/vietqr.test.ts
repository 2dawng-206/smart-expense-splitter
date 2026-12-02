import { describe, expect, it } from 'vitest';
import { buildVietQrUrl, isValidAccountNumber, isValidBankCode } from './vietqr';

describe('buildVietQrUrl', () => {
  it('ghép đúng URL img.vietqr.io (mẫu compact2) với số tiền và nội dung chuyển khoản', () => {
    expect(buildVietQrUrl({ bankCode: 'VCB', accountNumber: '0123456789', amount: 150000, content: 'SES8F3A21' })).toBe(
      'https://img.vietqr.io/image/VCB-0123456789-compact2.png?amount=150000&addInfo=SES8F3A21',
    );
  });
  it('mã hóa tên chủ tài khoản (tiếng Việt, khoảng trắng)', () => {
    const url = buildVietQrUrl({ bankCode: 'MB', accountNumber: '123456', amount: 1, content: 'SESABC123', accountName: 'NGUYEN VAN A' });
    expect(url.endsWith('&accountName=NGUYEN%20VAN%20A')).toBe(true);
    expect(buildVietQrUrl({ bankCode: 'MB', accountNumber: '123456', amount: 1, content: 'X', accountName: null })).not.toContain('accountName');
  });
  it('mã hóa nội dung để không chèn được tham số khác', () => {
    const url = buildVietQrUrl({ bankCode: 'MB', accountNumber: '123456', amount: 1, content: 'a&amount=999' });
    expect(url).toContain('addInfo=a%26amount%3D999');
  });
  it.each([['bankCode', { bankCode: 'V/../x' }], ['bankCode', { bankCode: 'A' }], ['account', { accountNumber: '12ab34' }], ['account', { accountNumber: '123' }], ['amount', { amount: 0 }], ['amount', { amount: 1.5 }]])(
    'từ chối %s không hợp lệ',
    (_n, over) => {
      expect(() => buildVietQrUrl({ bankCode: 'VCB', accountNumber: '0123456789', amount: 100, content: 'X', ...over })).toThrow(RangeError);
    },
  );
  it('bộ kiểm tra riêng', () => {
    expect(isValidBankCode('TPB')).toBe(true);
    expect(isValidBankCode('')).toBe(false);
    expect(isValidAccountNumber('0123456789012345678')).toBe(true);
    expect(isValidAccountNumber('01234567890123456789')).toBe(false);
  });
});
