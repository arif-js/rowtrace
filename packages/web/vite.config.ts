import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { demoProject } from './demo-plugin';

/**
 * Content Security Policy for the production build (the dev server needs inline scripts for
 * React Fast Refresh, so it is not applied there).
 *
 * The point is to stop injected script from running: API keys live in localStorage, so script
 * execution is the thing to prevent. Only same-origin scripts run; WASM compilation is allowed
 * for DuckDB. connect-src stays open to https: and localhost because users can point the
 * OpenAI-compatible provider at any endpoint (including a local Ollama). Self-hosters who only
 * use fixed providers can tighten it; see docs/self-hosting.md.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data: https: http://localhost:* http://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'rowtrace-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  };
}

// Relative base by default: the build can be served from any path on any static server.
// GitHub Pages sets ROWTRACE_BASE=/<repo>/ for absolute URLs.
export default defineConfig({
  base: process.env.ROWTRACE_BASE ?? './',
  plugins: [
    react(),
    contentSecurityPolicy(),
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
