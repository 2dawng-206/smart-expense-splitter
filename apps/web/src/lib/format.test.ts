import { describe, expect, it } from 'vitest';
import { STATUS_LABEL, formatVnd } from './format';

describe('format', () => {
  it('formatVnd dùng dấu chấm ngăn cách hàng nghìn', () => {
    expect(formatVnd(150000).replace(/\s/g, ' ')).toBe('150.000 ₫');
    expect(formatVnd(10_000_000_000).replace(/\s/g, ' ')).toBe('10.000.000.000 ₫');
  });
  it('đủ nhãn cho 6 trạng thái', () => {
    expect(Object.keys(STATUS_LABEL)).toHaveLength(6);
  });
});
