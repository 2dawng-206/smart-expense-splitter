import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1),
    DIRECT_URL: z.string().min(1),
    // Bỏ dấu "/" cuối để ghép đường dẫn an toàn
    FRONTEND_URL: z
      .string()
      .url()
      .transform((v) => v.replace(/\/+$/, '')),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    ACCESS_TOKEN_SECRET: z.string().min(32, 'Cần >= 32 ký tự'),
    REFRESH_TOKEN_SECRET: z.string().min(32, 'Cần >= 32 ký tự'),
    CLOUDINARY_CLOUD_NAME: z.string().min(1),
    CLOUDINARY_API_KEY: z.string().min(1),
    CLOUDINARY_API_SECRET: z.string().min(1),
    // Ngưỡng dùng Bitmask DP (n <= ngưỡng) thay vì Greedy. Hạ xuống 15 nếu CPU Render chậm.
    DP_THRESHOLD: z.coerce.number().int().min(1).max(20).default(18),
    // Số proxy đứng trước app (Vercel -> Render = 2). Chỉnh qua env sau khi test thật.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(2),
  })
  // Production: cookie `Secure` + Google OAuth bắt buộc HTTPS; FRONTEND_URL trỏ localhost là cấu hình sai
  .refine((e) => e.NODE_ENV !== 'production' || /^https:\/\/(?!localhost|127\.|0\.0\.0\.0)/.test(e.FRONTEND_URL), {
    message: 'Production yêu cầu FRONTEND_URL dạng https://<domain> (không phải localhost)',
    path: ['FRONTEND_URL'],
  })
  .refine((e) => e.ACCESS_TOKEN_SECRET !== e.REFRESH_TOKEN_SECRET, {
    message: 'ACCESS_TOKEN_SECRET và REFRESH_TOKEN_SECRET phải khác nhau',
    path: ['REFRESH_TOKEN_SECRET'],
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Biến môi trường không hợp lệ:\n${details}`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
