import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorHandler } from './errorHandler';
import { MAX_UPLOAD_BYTES, receiptUpload } from './upload';

// Test tích hợp thật: Express + multer + file-type, gửi multipart bằng fetch (không mock).
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.post('/up', receiptUpload, (req, res) => {
    res.json({ mime: req.uploadedImage!.mime, bytes: req.uploadedImage!.buffer.length });
  });
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const pad = (head: number[], size = 64) => Uint8Array.from([...head, ...new Array(Math.max(0, size - head.length)).fill(0)]);
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const WEBP = pad([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const GIF = pad([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const EXE = pad([0x4d, 0x5a, 0x90, 0x00]);

async function send(bytes: Uint8Array | string, opts: { field?: string; filename?: string; type?: string } = {}) {
  const form = new FormData();
  form.append(opts.field ?? 'file', new Blob([bytes], { type: opts.type ?? 'image/jpeg' }), opts.filename ?? 'bill.jpg');
  const res = await fetch(`${base}/up`, { method: 'POST', body: form });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

describe('receiptUpload (multer 3 MB + magic bytes)', () => {
  it.each([
    ['JPEG', JPEG, 'image/jpeg'],
    ['PNG', PNG, 'image/png'],
    ['WebP', WEBP, 'image/webp'],
  ])('nhận %s thật và trả về mime PHÁT HIỆN', async (_n, bytes, mime) => {
    const r = await send(bytes);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ mime, bytes: bytes.length });
  });

  it('mime do mình phát hiện, không tin Content-Type client khai (PNG khai là image/jpeg)', async () => {
    const r = await send(PNG, { type: 'image/jpeg', filename: 'x.jpg' });
    expect(r.body.mime).toBe('image/png');
  });

  it.each([
    ['GIF', GIF],
    ['file thực thi (EXE) đội lốt .jpg', EXE],
    ['văn bản/HTML đội lốt .jpg', '<html><script>alert(1)</script></html>'],
  ])('từ chối %s => 415', async (_n, bytes) => {
    const r = await send(bytes, { type: 'image/jpeg', filename: 'fake.jpg' });
    expect(r.status).toBe(415);
    expect(r.body.error.code).toBe('UNSUPPORTED_IMAGE_TYPE');
  });

  it('file đúng 3 MB được nhận, vượt 3 MB => 413 FILE_TOO_LARGE', async () => {
    const ok = new Uint8Array(MAX_UPLOAD_BYTES); ok.set(JPEG);
    expect((await send(ok)).status).toBe(200);

    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1); big.set(JPEG);
    const r = await send(big);
    expect(r.status).toBe(413);
    expect(r.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('sai tên trường (không phải "file") => 400', async () => {
    const r = await send(JPEG, { field: 'image' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('INVALID_UPLOAD');
  });

  it('không gửi file => 400 FILE_REQUIRED', async () => {
    const form = new FormData();
    const res = await fetch(`${base}/up`, { method: 'POST', body: form });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe('FILE_REQUIRED');
  });

  it('field text kèm theo bị từ chối', async () => {
    const form = new FormData();
    form.append('note', 'hello');
    form.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'a.jpg');
    const res = await fetch(`${base}/up`, { method: 'POST', body: form });
    expect(res.status).toBe(400);
  });
});
