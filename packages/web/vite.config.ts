import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { demoProject } from './demo-plugin';

// Relative base by default: the build can be served from any path on any static server.
// GitHub Pages sets ROWTRACE_BASE=/<repo>/ for absolute URLs.
export default defineConfig({
  base: process.env.ROWTRACE_BASE ?? './',
  plugins: [
    react(),
    demoProject(fileURLToPath(new URL('../../examples/support-tickets', import.meta.url))),
  ],
  resolve: {
    alias: {
      '@rowtrace/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
    },
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      output: {
        manualChunks: {
          monaco: ['monaco-editor'],
          flow: ['@xyflow/react'],
        },
      },
    },
  },
  optimizeDeps: { exclude: ['@duckdb/duckdb-wasm'] },
  server: { port: 5173 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as never);
