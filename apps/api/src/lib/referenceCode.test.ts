import { describe, expect, it } from 'vitest';
import { generateReferenceCode } from './referenceCode';

describe('generateReferenceCode', () => {
  it('dạng SES + 6 ký tự chữ/số IN HOA, không gạch ngang, không ký tự dễ nhầm (I, L, O, U)', () => {
    for (let i = 0; i < 500; i++) expect(generateReferenceCode()).toMatch(/^SES[0-9A-HJKMNP-TV-Z]{6}$/);
  });
  it('ngẫu nhiên: 5000 mã gần như không trùng', () => {
    const set = new Set(Array.from({ length: 5000 }, generateReferenceCode));
    expect(set.size).toBeGreaterThan(4990);
  });
  it('mọi ký tự trong bảng chữ đều xuất hiện (chọn đều)', () => {
    const seen = new Set(Array.from({ length: 3000 }, generateReferenceCode).join('').replace(/SES/g, ''));
    expect(seen.size).toBe(32);
  });
});
