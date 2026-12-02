const vnd = new Intl.NumberFormat('vi-VN');

export const formatVnd = (amount: number): string => `${vnd.format(amount)} ₫`;

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

export const STATUS_LABEL = {
  AWAITING_PROOF: 'Chờ chứng từ',
  PENDING: 'Chờ xác nhận',
  DISPUTED: 'Đang tranh chấp',
  CONFIRMED: 'Đã xác nhận',
  REJECTED: 'Bị từ chối',
  CANCELLED: 'Đã hủy',
} as const;
