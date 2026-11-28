import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    include: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'server/**/*.{test,spec}.{mjs,js,ts}',
    ],
    // 机器有并发时给足超时；真挂死照样会红
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
