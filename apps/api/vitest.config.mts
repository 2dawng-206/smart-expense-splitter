import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['src/integration/**', 'node_modules/**'], // test tích hợp cần Postgres thật: chạy bằng `npm run test:integration`
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/**/*.test.ts'],
      // Logic tiền/chia dư/sổ cái: bắt buộc phủ 100%
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
    // Biến môi trường giả để config/env.ts parse được khi chạy test
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      DIRECT_URL: 'postgresql://user:pass@localhost:5432/test',
      FRONTEND_URL: 'http://localhost:5173',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      ACCESS_TOKEN_SECRET: 'test-access-secret-test-access-secret-1234',
      CLOUDINARY_CLOUD_NAME: 'democloud',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
      REFRESH_TOKEN_SECRET: 'test-refresh-secret-test-refresh-secret-1234',
    },
  },
});
