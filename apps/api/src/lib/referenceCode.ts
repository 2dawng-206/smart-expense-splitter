import { randomBytes } from 'node:crypto';

// 32 ký tự (bỏ I, L, O, U cho khỏi nhầm khi gõ tay) => `byte & 31` chọn đều, không lệch xác suất
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 6;

/** Mã đối soát chuyển khoản: chữ + số IN HOA, không gạch ngang. Ví dụ `SES8F3A21`. */
export function generateReferenceCode(): string {
  const bytes = randomBytes(CODE_LENGTH);
  let code = 'SES';
  for (const b of bytes) code += ALPHABET[b & 31];
  return code;
}
