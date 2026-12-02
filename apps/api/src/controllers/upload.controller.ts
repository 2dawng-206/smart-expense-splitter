import type { Request, Response } from 'express';
import { uploadReceiptImage } from '../lib/imageStorage';

/** POST /api/groups/:groupId/receipts — trả về URL để gắn vào `receiptImageUrl` khi tạo/sửa hóa đơn. */
export async function uploadReceipt(req: Request, res: Response): Promise<void> {
  const url = await uploadReceiptImage(req.uploadedImage!.buffer);
  res.status(201).json({ url });
}
