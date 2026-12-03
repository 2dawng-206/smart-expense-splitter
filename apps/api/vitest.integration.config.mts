import { defineConfig } from 'vitest/config';

// Integration test: chạy với PostgreSQL THẬT (mỗi file test một database tạm). Chạy: npm run test:integration
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/integration/**/*.int.test.ts'],
    setupFiles: ['src/integration/setup.ts'],
    fileParallelism: false, // mỗi file tự tạo/xóa database riêng; chạy lần lượt cho nhẹ máy
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://unused:unused@localhost:5432/unused', // prisma bị thay bằng client trỏ DB tạm
      DIRECT_URL: 'postgresql://unused:unused@localhost:5432/unused',
      FRONTEND_URL: 'http://localhost:5173',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      ACCESS_TOKEN_SECRET: 'test-access-secret-test-access-secret-1234',
      REFRESH_TOKEN_SECRET: 'test-refresh-secret-test-refresh-secret-1234',
      CLOUDINARY_CLOUD_NAME: 'democloud',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
    },
  },
});
