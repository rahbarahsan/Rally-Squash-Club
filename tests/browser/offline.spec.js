import { expect, test } from '@playwright/test';
import { enter, listen } from './helpers.js';

test.use({ serviceWorkers: 'allow' });

test('opens without a connection once it has been opened with one', async ({
  page,
  context,
}) => {
  const problems = listen(page);
  await enter(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  const files = [];
  page.on('response', (r) =>
    files.push({ url: r.url(), kept: r.fromServiceWorker() }),
  );
  await page.reload();
  await expect(page.locator('#boot.ready')).toBeVisible({ timeout: 60000 });
  await page.locator('#boot').click();
  await expect(page.locator('#boot')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.app.screenName)).toBe('home');
  expect(files.some((f) => f.url.endsWith('athletes.bin'))).toBe(true);
  expect(files.filter((f) => /^http/.test(f.url) && !f.kept)).toEqual([]);
  expect(problems).toEqual([]);
});
