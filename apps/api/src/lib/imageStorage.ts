import { randomUUID } from 'node:crypto';
import { cloudinary } from '../config/cloudinary';
import { AppError } from './errors';
import { RECEIPT_FOLDER } from './receiptUrl';

/** Upload buffer ảnh (đã qua kiểm tra magic bytes) lên Cloudinary với tên là UUIDv4 ngẫu nhiên. Trả về secure_url. */
export function uploadReceiptImage(buffer: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: RECEIPT_FOLDER,
        public_id: randomUUID(), // không dùng tên file của client (tránh lộ thông tin / ghi đè / path lạ)
        resource_type: 'image',
        allowed_formats: ['jpg', 'png', 'webp'], // lớp phòng thủ thứ 2 phía Cloudinary
        overwrite: false,
      },
      (error, result) => {
        if (error || !result) {
          reject(new AppError(502, 'UPLOAD_FAILED', 'Không tải được ảnh lên kho lưu trữ, vui lòng thử lại'));
          return;
        }
        resolve(result.secure_url);
      },
    );
    stream.end(buffer);
  });
}
