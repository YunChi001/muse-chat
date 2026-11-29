import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: { target: 'es2020', outDir: 'dist', chunkSizeWarningLimit: 1500 },
  test: { globals: true, environment: 'jsdom', setupFiles: ['tests/setup.ts'] },
} as any);
