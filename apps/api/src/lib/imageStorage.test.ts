import { beforeEach, describe, expect, it, vi } from 'vitest';

const { uploadStream } = vi.hoisted(() => ({ uploadStream: vi.fn() }));
vi.mock('../config/cloudinary', () => ({ cloudinary: { uploader: { upload_stream: uploadStream } } }));

import { uploadReceiptImage } from './imageStorage';
import { isOwnReceiptUrl } from './receiptUrl';

type Cb = (err: unknown, result?: { secure_url: string }) => void;

beforeEach(() => uploadStream.mockReset());

describe('uploadReceiptImage', () => {
  it('upload với public_id UUIDv4 ngẫu nhiên, đúng thư mục, chỉ nhận jpg/png/webp, rồi trả secure_url', async () => {
    const end = vi.fn();
    uploadStream.mockImplementation((_opts: unknown, cb: Cb) => ({
      end: (buf: Buffer) => { end(buf); cb(null, { secure_url: 'https://res.cloudinary.com/democloud/image/upload/v1/x.jpg' }); },
    }));
    const data = Buffer.from([1, 2, 3]);
    await expect(uploadReceiptImage(data)).resolves.toBe('https://res.cloudinary.com/democloud/image/upload/v1/x.jpg');

    const opts = uploadStream.mock.calls[0]![0];
    expect(opts.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(opts).toMatchObject({ folder: 'smart-expense-splitter/receipts', resource_type: 'image', overwrite: false, allowed_formats: ['jpg', 'png', 'webp'] });
    expect(end).toHaveBeenCalledWith(data);
  });

  it('mỗi lần upload dùng một public_id khác nhau', async () => {
    uploadStream.mockImplementation((_o: unknown, cb: Cb) => ({ end: () => cb(null, { secure_url: 'u' }) }));
    await uploadReceiptImage(Buffer.from([1]));
    await uploadReceiptImage(Buffer.from([1]));
    expect(uploadStream.mock.calls[0]![0].public_id).not.toBe(uploadStream.mock.calls[1]![0].public_id);
  });

  it('URL theo mẫu Cloudinary trả về khớp bộ kiểm tra isOwnReceiptUrl', () => {
    const id = '3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b';
    expect(isOwnReceiptUrl(`https://res.cloudinary.com/democloud/image/upload/v17/smart-expense-splitter/receipts/${id}.jpg`)).toBe(true);
  });

  it.each([
    ['Cloudinary báo lỗi', (cb: Cb) => cb(new Error('boom'))],
    ['không có kết quả', (cb: Cb) => cb(null, undefined)],
  ])('%s => AppError 502 UPLOAD_FAILED', async (_n, respond) => {
    uploadStream.mockImplementation((_o: unknown, cb: Cb) => ({ end: () => respond(cb) }));
    await expect(uploadReceiptImage(Buffer.from([1]))).rejects.toMatchObject({ status: 502, code: 'UPLOAD_FAILED' });
  });
});
