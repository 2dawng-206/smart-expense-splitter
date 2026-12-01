/**
 * Tiền lưu BIGINT (VND). Prisma trả về `bigint`, còn JSON.stringify không serialize được bigint
 * và trộn bigint/number sẽ ném TypeError. Quy tắc: ở tầng Repository convert tường minh
 * bằng các hàm dưới đây, các tầng phía trên (service/controller) chỉ làm việc với `number`.
 */

/** Trần 10 tỷ VND — khớp với CHECK constraint trong DB. */
export const MAX_AMOUNT_VND = 10_000_000_000;

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

/** bigint | number (từ DB) -> number an toàn. Ném RangeError nếu mất độ chính xác. */
export function toSafeNumber(value: bigint | number): number {
  if (typeof value === 'bigint') {
    if (value > MAX_SAFE || value < MIN_SAFE) {
      throw new RangeError(`Giá trị tiền vượt ngưỡng an toàn của number: ${value.toString()}`);
    }
    return Number(value);
  }
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Giá trị tiền không phải số nguyên an toàn: ${String(value)}`);
  }
  return value;
}

/** Biến thể cho cột nullable. */
export function toSafeNumberOrNull(value: bigint | number | null | undefined): number | null {
  return value === null || value === undefined ? null : toSafeNumber(value);
}

/** number -> bigint để ghi xuống DB. Ném RangeError nếu không phải số nguyên an toàn. */
export function toBigInt(value: number): bigint {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Giá trị tiền không phải số nguyên an toàn: ${String(value)}`);
  }
  return BigInt(value);
}
