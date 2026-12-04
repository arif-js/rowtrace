import { defineConfig, devices } from '@playwright/test';

// Smoke tests run against the production build served statically (`vite preview`),
// which is exactly what gets deployed.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:4317', trace: 'off' },
  webServer: {
    command: 'pnpm exec vite preview --port 4317 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4317',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.ROWTRACE_CHROMIUM
          ? { launchOptions: { executablePath: process.env.ROWTRACE_CHROMIUM } }
          : {}),
      },
    },
  ],
});
