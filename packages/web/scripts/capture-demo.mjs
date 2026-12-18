// Captures the frames used for docs/assets/demo.gif from a running preview build.
//   pnpm --filter @rowtrace/web build && pnpm --filter @rowtrace/web exec vite preview --port 4317
//   node packages/web/scripts/capture-demo.mjs <frames-dir>
// Then assemble the frames into a GIF with any tool (the repository's GIF was made with Pillow).
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'demo-frames';
const browser = await chromium.launch(
  process.env.ROWTRACE_CHROMIUM ? { executablePath: process.env.ROWTRACE_CHROMIUM } : {},
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
let n = 0;
const shot = async (pause = 400) => {
  await page.waitForTimeout(pause);
  await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}.png` });
};
await page.goto(process.env.ROWTRACE_URL ?? 'http://127.0.0.1:4317/');
await shot();
await page.getByTestId('open-demo').click();
await page.getByTestId('run-status').filter({ hasText: 'ok' }).waitFor({ timeout: 60_000 });
await shot(800);
await page.getByTestId('call-grid').getByText('classify').nth(3).click();
await shot();
await page.getByTestId('node-classify').click();
await page.getByTestId('approval-box').scrollIntoViewIfNeeded();
await shot(1200);
await page.getByTestId('tab-data').click();
await page.getByTestId('dataset-picker').selectOption('tickets_tagged');
await shot(800);
await page.getByTestId('dataset-picker').selectOption('category_summary');
await shot(800);
await page.getByTestId('tab-runs').click();
await shot();
await browser.close();
