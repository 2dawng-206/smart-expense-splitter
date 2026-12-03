import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const BASE = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@h/db',
  DIRECT_URL: 'postgresql://u:p@h/db',
  FRONTEND_URL: 'https://ses.vercel.app/',
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  ACCESS_TOKEN_SECRET: 'a'.repeat(40),
  REFRESH_TOKEN_SECRET: 'b'.repeat(40),
  CLOUDINARY_CLOUD_NAME: 'c',
  CLOUDINARY_API_KEY: 'k',
  CLOUDINARY_API_SECRET: 's',
};

async function load(over: Record<string, string | undefined> = {}) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...BASE, ...over })) v === undefined ? vi.stubEnv(k, '') : vi.stubEnv(k, v);
  return import('./env');
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe('config/env — kiểm tra cấu hình khi khởi động', () => {
  it('cấu hình production hợp lệ; FRONTEND_URL được bỏ dấu "/" cuối; mặc định TRUST_PROXY_HOPS=2, DP_THRESHOLD=18', async () => {
    const { env, isProd } = await load();
    expect(isProd).toBe(true);
    expect(env.FRONTEND_URL).toBe('https://ses.vercel.app');
    expect(env.TRUST_PROXY_HOPS).toBe(2);
    expect(env.DP_THRESHOLD).toBe(18);
  });

  it.each(['http://ses.vercel.app', 'https://localhost:5173', 'http://localhost:5173', 'https://127.0.0.1'])('production từ chối FRONTEND_URL không an toàn: %s', async (url) => {
    await expect(load({ FRONTEND_URL: url })).rejects.toThrow(/FRONTEND_URL/);
  });

  it('development vẫn cho phép http://localhost', async () => {
    const { env } = await load({ NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173' });
    expect(env.FRONTEND_URL).toBe('http://localhost:5173');
  });

  it('2 secret phải khác nhau và đủ dài (>= 32 ký tự)', async () => {
    await expect(load({ REFRESH_TOKEN_SECRET: 'a'.repeat(40) })).rejects.toThrow(/phải khác nhau/);
    await expect(load({ ACCESS_TOKEN_SECRET: 'ngan' })).rejects.toThrow(/ACCESS_TOKEN_SECRET/);
  });

  it('thiếu biến bắt buộc => lỗi nêu đúng tên biến (không khởi động với cấu hình thiếu)', async () => {
    await expect(load({ GOOGLE_CLIENT_ID: undefined })).rejects.toThrow(/GOOGLE_CLIENT_ID/);
    await expect(load({ CLOUDINARY_API_SECRET: undefined })).rejects.toThrow(/CLOUDINARY_API_SECRET/);
  });

  it('DP_THRESHOLD và TRUST_PROXY_HOPS đọc từ biến môi trường, có giới hạn', async () => {
    const { env } = await load({ DP_THRESHOLD: '15', TRUST_PROXY_HOPS: '1' });
    expect([env.DP_THRESHOLD, env.TRUST_PROXY_HOPS]).toEqual([15, 1]);
    await expect(load({ DP_THRESHOLD: '25' })).rejects.toThrow(/DP_THRESHOLD/);
  });
});
