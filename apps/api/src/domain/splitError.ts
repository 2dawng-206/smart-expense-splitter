/** Lỗi dữ liệu chia tiền (tầng domain không phụ thuộc HTTP). Service sẽ đổi sang AppError 400. */
export class SplitError extends Error {
  constructor(
    public readonly code: 'SPLIT_INVALID' | 'SPLIT_SUM_MISMATCH',
    message: string,
  ) {
    super(message);
    this.name = 'SplitError';
  }
}
