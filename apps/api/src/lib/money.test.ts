import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_VND, toBigInt, toSafeNumber, toSafeNumberOrNull } from './money';

describe('money helpers', () => {
  it('chuyển bigint an toàn sang number', () => {
    expect(toSafeNumber(150_000n)).toBe(150_000);
    expect(toSafeNumber(BigInt(MAX_AMOUNT_VND))).toBe(MAX_AMOUNT_VND);
  });

  it('chấp nhận number nguyên an toàn', () => {
    expect(toSafeNumber(42)).toBe(42);
  });

  it('ném lỗi khi bigint vượt ngưỡng an toàn', () => {
    expect(() => toSafeNumber(BigInt(Number.MAX_SAFE_INTEGER) + 1n)).toThrow(RangeError);
    expect(() => toSafeNumber(BigInt(Number.MIN_SAFE_INTEGER) - 1n)).toThrow(RangeError);
  });

  it('ném lỗi khi number không phải số nguyên an toàn', () => {
    expect(() => toSafeNumber(1.5)).toThrow(RangeError);
    expect(() => toSafeNumber(Number.NaN)).toThrow(RangeError);
    expect(() => toSafeNumber(2 ** 53)).toThrow(RangeError);
  });

  it('xử lý null/undefined cho cột nullable', () => {
    expect(toSafeNumberOrNull(null)).toBeNull();
    expect(toSafeNumberOrNull(undefined)).toBeNull();
    expect(toSafeNumberOrNull(10n)).toBe(10);
  });

  it('toBigInt chỉ nhận số nguyên an toàn', () => {
    expect(toBigInt(99)).toBe(99n);
    expect(() => toBigInt(0.1)).toThrow(RangeError);
    expect(() => toBigInt(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('JSON.stringify hoạt động sau khi convert (bigint thô thì không)', () => {
    expect(() => JSON.stringify({ amount: 5n })).toThrow(TypeError);
    expect(JSON.stringify({ amount: toSafeNumber(5n) })).toBe('{"amount":5}');
  });
});
