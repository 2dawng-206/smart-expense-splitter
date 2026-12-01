/** Lỗi nghiệp vụ có chủ đích: errorHandler trả đúng status + code cho client. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
