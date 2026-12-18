import { expect, test } from '@playwright/test';

const CSV = [
  'id,name,amount',
  ...Array.from({ length: 120 }, (_, i) => `${i + 1},item ${i + 1},${(i % 7) * 10}`),
].join('\n');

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

test('the demo opens and runs from the bundled call log without an API key', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-demo').click();
  await expect(page.getByTestId('node-classify')).toBeVisible();
  await expect(page.getByTestId('run-status')).toContainText('ok', { timeout: 60_000 });
  await expect(page.getByTestId('node-classify')).toContainText('approved');

  await page.getByTestId('tab-calls').click();
  await expect(page.getByTestId('call-count')).toContainText(/\d+ calls/);
  // pick a call that had PII masked and check the prompt as sent
  await page.getByTestId('call-status-filter').selectOption('cached');
  await page.getByTestId('call-grid').getByText('classify').first().click();
  await expect(page.getByTestId('call-detail')).toContainText('Prompt as sent');
  await expect(page.getByTestId('call-detail')).not.toContainText('@example.');

  await page.getByTestId('tab-data').click();
  await page.getByTestId('dataset-picker').selectOption('category_summary');
  await expect(page.getByTestId('row-count')).toContainText('5 rows');
});
