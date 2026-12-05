import { expect, test } from '@playwright/test';

const CSV = [
  'id,name,amount',
  ...Array.from({ length: 120 }, (_, i) => `${i + 1},item ${i + 1},${(i % 7) * 10}`),
].join('\n');

// The production build ships a Content Security Policy. Fail any test where it blocks something
// the app itself needs (DuckDB WASM, workers, Monaco, fonts, the demo).
let cspViolations: string[] = [];
test.beforeEach(({ page }) => {
  cspViolations = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text());
  });
});
test.afterEach(() => {
  expect(cspViolations).toEqual([]);
});

test('the production build ships a Content Security Policy', async ({ page }) => {
  await page.goto('/');
  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');
  expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(csp).toContain("object-src 'none'");
});

test('landing page loads without any network calls to third parties', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (
      u.hostname !== '127.0.0.1' &&
      !u.protocol.startsWith('data') &&
      !u.protocol.startsWith('blob')
    )
      external.push(r.url());
  });
  await page.goto('/');
  await expect(page.getByTestId('open-demo')).toBeVisible();
  // the only allowed outside requests are DuckDB extension downloads when not self-hosted
  expect(external.filter((u) => !u.includes('extensions.duckdb.org'))).toEqual([]);
});

test('import a CSV, add a SQL step and run it', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('project name').fill('smoke');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('canvas')).toBeVisible();

  await page
    .getByTestId('file-input')
    .setInputFiles({ name: 'orders.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await expect(page.getByTestId('node-@orders')).toBeVisible();

  await page.getByTestId('node-@orders').click();
  await page.getByTestId('add-sql').click();
  await expect(page.getByTestId('step-editor')).toBeVisible();

  await page.getByTestId('run-step').click();
  await expect(page.getByTestId('row-count')).toContainText('100 rows', { timeout: 60_000 });
  await expect(page.getByTestId('node-sql')).toContainText('fresh');
});

test('the bundled demo opens with a finished, approved run and no API key', async ({ page }) => {
  await page.goto('/#demo');
  // The demo canvas shows the real pipeline once loaded (no "does not include the demo" toast).
  await expect(page.getByTestId('canvas')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('node-classify')).toBeVisible();
  await expect(page.getByTestId('node-summary')).toContainText('fresh', { timeout: 90_000 });
  // The call log has rows that were replayed from the bundled cache.
  await page.getByTestId('tab-calls').click();
  await expect(page.getByTestId('call-count')).toContainText('calls');
  await expect(page.getByTestId('toast-error')).toHaveCount(0);
});
