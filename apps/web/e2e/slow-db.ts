import type { Page, TestInfo } from '@playwright/test';

/**
 * The "slow-db" project (playwright.config.ts): the browser's database reads (PostgREST) answer ~300 ms late, as on a
 * busy CI runner. The coach shell pages (app/(coach-shell)) read their data in the browser, so races between those
 * reads and the coach's next tap show up here every time instead of now and then on CI. A spec that wants it calls
 * this in a beforeEach; in every other project it does nothing.
 */
export async function slowDatabase(page: Page, info: TestInfo): Promise<void> {
  if (info.project.name !== 'slow-db') return;
  await page.route('**/rest/v1/**', async (route) => {
    await new Promise((ok) => setTimeout(ok, 300));
    await route.continue();
  });
}
