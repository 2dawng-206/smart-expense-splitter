/** Vi phạm bất biến sổ cái / dữ liệu đầu vào thuật toán. Gặp lỗi này nghĩa là dữ liệu hoặc code sai (không phải lỗi người dùng). */
export class LedgerError extends Error {
  constructor(
    public readonly code:
      | 'UNBALANCED'
      | 'EXPENSE_INCONSISTENT'
      | 'UNKNOWN_MEMBER'
      | 'DUPLICATE_MEMBER'
      | 'INVALID_AMOUNT'
      | 'INVALID_CONFIG'
      | 'UNSETTLED',
    message: string,
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}
