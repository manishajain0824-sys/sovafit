import { expect, test } from '@playwright/test';
import { signInAsCoach } from './helpers';

// The Library row (Workouts | Exercises | Programs | Calculators | Planner, one row that scrolls by itself on phones) on narrow phones: no label is cut off and the page never scrolls
// sideways. The Assessments row (Clients | In person | InBody scans | Corrective | Forms, AS2) never makes the page scroll sideways
// either (it scrolls by itself when it has to).
for (const width of [375, 320]) {
  test(`the Library section row fits at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await signInAsCoach(page);
    await page.goto('/workouts');
    const links = page.getByRole('navigation', { name: 'Library sections' }).getByRole('link');
    await expect(links).toHaveCount(5);
    for (const link of await links.all()) {
      expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${await link.textContent()} is cut off`).toBe(true);
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

  test(`the Assessments section row fits at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await signInAsCoach(page);
    await page.goto('/assessments/corrective/templates');
    const links = page.getByRole('navigation', { name: 'Assessments sections' }).getByRole('link');
    await expect(links).toHaveCount(5);
    for (const link of await links.all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
