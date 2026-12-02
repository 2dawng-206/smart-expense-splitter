import { describe, expect, it } from 'vitest';
import { isOwnReceiptUrl } from './receiptUrl';

const BASE = 'https://res.cloudinary.com/democloud/image/upload';
const UUID = '3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b';
const F = 'smart-expense-splitter/receipts';

describe('isOwnReceiptUrl', () => {
  it.each([
    `${BASE}/v1733100000/${F}/${UUID}.jpg`,
    `${BASE}/v1/${F}/${UUID}.png`,
    `${BASE}/${F}/${UUID}.webp`,
    `${BASE}/${F}/${UUID}`,
  ])('chấp nhận URL do hệ thống tạo: %s', (u) => expect(isOwnReceiptUrl(u)).toBe(true));

  it.each([
    ['cloud khác', `https://res.cloudinary.com/evil/image/upload/v1/${F}/${UUID}.jpg`],
    ['http (không TLS)', `http://res.cloudinary.com/democloud/image/upload/v1/${F}/${UUID}.jpg`],
    ['host khác', `https://evil.com/democloud/image/upload/v1/${F}/${UUID}.jpg`],
    ['thư mục khác', `${BASE}/v1/other-folder/${UUID}.jpg`],
    ['tên không phải UUID', `${BASE}/v1/${F}/my-photo.jpg`],
    ['đuôi lạ', `${BASE}/v1/${F}/${UUID}.svg`],
    ['path traversal', `${BASE}/v1/${F}/../../x/${UUID}.jpg`],
    ['kèm query string', `${BASE}/v1/${F}/${UUID}.jpg?x=1`],
    ['kèm biến đổi lạ', `${BASE}/w_9999/${F}/${UUID}.jpg`],
    ['javascript:', 'javascript:alert(1)'],
    ['rỗng', ''],
  ])('từ chối: %s', (_n, u) => expect(isOwnReceiptUrl(u)).toBe(false));
});
