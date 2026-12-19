import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    // En desarrollo, /api se envía al Worker local (wrangler dev, puerto 8787).
    proxy: { '/api': 'http://localhost:8787' },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
