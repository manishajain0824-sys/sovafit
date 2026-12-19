// Drives Dana's Initial assessment through the real coach website, as a coach does (same clicks as
// apps/web/e2e/assessment-findings.spec.ts), so the pictures show what the app really draws.
import type { Page } from '@playwright/test';

const rating = (page: Page, checkpoint: string, side: 'left' | 'right') => page.getByRole('group', { name: `${checkpoint}, ${side}`, exact: true });

/** Initial: overhead squat, knees caving in and heels lifting; then through Limitations to the findings review. */
export async function runInitial(page: Page, clientId: string, step?: (name: string) => Promise<void>) {
  await page.goto(`/clients/${clientId}/limitations`);
  await page.getByRole('button', { name: 'Start Initial' }).click();
  const pick = page.getByRole('dialog', { name: 'Initial · pick tests' });
  await pick.getByRole('checkbox', { name: 'Overhead squat', exact: true }).check();
  await pick.getByRole('button', { name: 'Start · 1 test' }).click();
  await page.getByRole('dialog', { name: 'Before the tests' }).getByRole('button', { name: 'Start tests' }).click();
  await page.getByRole('heading', { level: 1, name: 'Overhead squat' }).waitFor();
  await rating(page, 'Cave in (valgus)', 'left').getByRole('button', { name: 'Slight' }).click();
  await rating(page, 'Cave in (valgus)', 'right').getByRole('button', { name: 'Slight' }).click();
  await rating(page, 'Heels lift', 'left').getByRole('button', { name: 'Slight' }).click();
  await rating(page, 'Heels lift', 'right').getByRole('button', { name: 'Slight' }).click();
  await page.getByText('Draft saved').waitFor();
  await step?.('test');
  await page.getByRole('button', { name: 'Next: Limitations & injuries' }).click();
  await page.getByTestId('assessment-limitations-step').waitFor();
  await step?.('limitations-step');
  await page.getByRole('button', { name: 'Next: Summary' }).click();
  await page.getByTestId('assessment-findings').waitFor();
  await step?.('findings');
}

/** Two flags on the client's Limitations & injuries tab (pain in the left knee and the right shoulder). */
export async function addFlags(page: Page, clientId: string) {
  await page.goto(`/clients/${clientId}/limitations`);
  for (const [part, side] of [['Knee', 'L'], ['Shoulders', 'R']] as const) {
    await page.getByRole('button', { name: '+ Flag' }).click();
    const sheet = page.getByRole('dialog', { name: 'New flag' });
    await sheet.getByRole('combobox', { name: 'Body part' }).selectOption({ label: part });
    await sheet.getByRole('radio', { name: 'Pain' }).click();
    await sheet.getByRole('radio', { name: side, exact: true }).click();
    await sheet.getByRole('button', { name: 'Save flag' }).click();
    await sheet.waitFor({ state: 'hidden' });
  }
  await page.getByRole('button', { name: 'Resolve' }).nth(1).waitFor();
}
