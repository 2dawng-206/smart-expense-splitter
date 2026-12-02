import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Dev: gọi /api cùng origin, Vite chuyển tiếp sang API (production dùng rewrite trong vercel.json)
  server: { proxy: { '/api': 'http://localhost:4000' } },
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}'] },
});
