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
