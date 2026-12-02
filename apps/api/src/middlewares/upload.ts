import type { NextFunction, Request, Response } from 'express';
import { fromBuffer } from 'file-type';
import multer from 'multer';
import { AppError } from '../lib/errors';

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Bước 1: nhận multipart vào RAM, giới hạn 3 MB / 1 file / không có field text khác. */
const parseSingleFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 },
}).single('file');

/**
 * Bước 2: kiểm tra định dạng THẬT bằng magic bytes. Không tin `Content-Type` hay đuôi file do client gửi
 * (file .jpg thực chất là .exe/.html vẫn bị chặn). Chỉ nhận JPEG / PNG / WebP.
 */
export async function validateImageMagicBytes(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!req.file) throw new AppError(400, 'FILE_REQUIRED', 'Thiếu file ảnh (trường "file")');
  const detected = await fromBuffer(req.file.buffer);
  if (!detected || !ALLOWED_MIME.has(detected.mime)) {
    throw new AppError(415, 'UNSUPPORTED_IMAGE_TYPE', 'Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP');
  }
  req.uploadedImage = { buffer: req.file.buffer, mime: detected.mime };
  next();
}

/** Dùng: router.post(path, ..., receiptUpload, controller) */
export const receiptUpload = [parseSingleFile, validateImageMagicBytes];
