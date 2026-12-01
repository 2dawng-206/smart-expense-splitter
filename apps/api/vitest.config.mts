import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Biến môi trường giả để config/env.ts parse được khi chạy test
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      DIRECT_URL: 'postgresql://user:pass@localhost:5432/test',
      FRONTEND_URL: 'http://localhost:5173',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      ACCESS_TOKEN_SECRET: 'test-access-secret-test-access-secret-1234',
      REFRESH_TOKEN_SECRET: 'test-refresh-secret-test-refresh-secret-1234',
    },
  },
});
