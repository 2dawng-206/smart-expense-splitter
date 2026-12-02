import { env } from '../config/env';

export const RECEIPT_FOLDER = 'smart-expense-splitter/receipts';

const UUID_V4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

/**
 * Chỉ chấp nhận URL ảnh do CHÍNH hệ thống này đã upload lên Cloudinary (đúng cloud, đúng thư mục, tên là UUIDv4).
 * Nếu cho phép URL tùy ý, client có thể gắn link bẩn/tracking pixel vào hóa đơn mà mọi thành viên sẽ tải về.
 */
export function isOwnReceiptUrl(url: string): boolean {
  const prefix = `https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
  if (!url.startsWith(prefix)) return false;
  return new RegExp(`^(v\\d+/)?${RECEIPT_FOLDER}/${UUID_V4}(\\.(jpg|jpeg|png|webp))?$`).test(url.slice(prefix.length));
}
