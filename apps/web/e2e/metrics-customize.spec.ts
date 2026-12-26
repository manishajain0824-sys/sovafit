import { expect, test, type Page } from '@playwright/test';
import { deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { APPLE_HEALTH_ONLY_KEYS } from '@caltracker/shared';
import { serviceClient } from './helpers';

// Metrics › Customize: the coach hides, reorders and adds metric tiles (his default for every client, or one client's
// own layout), logs a metric of his own, and the tab's sections run Body, InBody scans, Strength. Each test makes its
// own coach (in kg) and client(s).
const admin = serviceClient();
type Coach = Awaited<ReturnType<typeof newCoachWithClient>>;

async function newCoach(): Promise<Coach> {
  const c = await newCoachWithClient(admin, 'Customize');
  const u = await admin.from('profiles').update({ units: 'kg' }).eq('id', c.coachId);
  if (u.error) throw u.error;
  return c;
}

const cards = (page: Page) => page.getByRole('list', { name: 'Body metrics' });
const cardNames = (page: Page) => cards(page).locator('[data-metric]').evaluateAll((els) => els.map((e) => e.getAttribute('data-metric')));
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize metrics' });
const settled = async (page: Page) => {
  await expect(page.getByTestId('customize-metrics-body')).toHaveAttribute('data-pending', '0');
  await expect(page.getByTestId('customize-metrics-body')).toHaveAttribute('data-locked', 'false');
};

const SIZES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: 'iPad', viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true },
] as const;

for (const size of SIZES) {
  test.describe(`at ${size.name}`, () => {
    test.use({ viewport: size.viewport, isMobile: size.isMobile, hasTouch: size.hasTouch });

    test('the coach hides and reorders tiles for every client, with Undo, and InBody sits under Body', async ({ page }) => {
      const c = await newCoach();
      try {
        await signInAs(page, c.email);
        await page.goto(`/clients/${c.clientId}/metrics`);
        await expect.poll(() => cardNames(page)).toEqual(['weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm']);

        // Sections: Body, then InBody scans, then Strength.
        const order = await page.evaluate(() => {
          const at = (sel: string) => document.querySelector(sel);
          const body = at('[data-testid="body-metrics"]')!;
          const scans = at('[aria-labelledby="progress-heading"]')!;
          const strength = at('[data-testid="strength-section"]')!;
          return [
            Boolean(body.compareDocumentPosition(scans) & Node.DOCUMENT_POSITION_FOLLOWING),
            Boolean(scans.compareDocumentPosition(strength) & Node.DOCUMENT_POSITION_FOLLOWING),
          ];
        });
        expect(order).toEqual([true, true]);

        await page.getByRole('button', { name: 'Customize', exact: true }).click();
        await expect(page).toHaveURL(/[?&]sheet=customize-metrics/);
        await expect(sheet(page).getByRole('switch', { name: 'Custom layout for Cleo' })).toHaveAttribute('aria-checked', 'false');
        await sheet(page).getByRole('switch', { name: 'VO2 max' }).click();
        await expect(sheet(page).getByText('VO2 max hidden.')).toBeVisible();
        await settled(page);
        // Keyboard reorder on the handle: Waist up one place.
        await sheet(page).getByRole('button', { name: 'Reorder Waist' }).focus();
        await page.keyboard.press('ArrowUp');
        await settled(page);
        await sheet(page).getByRole('button', { name: 'Undo' }).click();
        await settled(page);
        await sheet(page).getByRole('button', { name: 'Reorder Resting heart rate' }).focus();
        await page.keyboard.press('ArrowUp');
        await settled(page);
        await page.goBack();
        await expect(sheet(page)).toBeHidden();
        await expect.poll(() => cardNames(page)).toEqual(['weight_kg', 'body_fat_pct', 'smm_kg', 'resting_hr_bpm', 'waist_cm']);

        // A refresh keeps it, and a second client gets the same default.
        await page.reload();
        await expect.poll(() => cardNames(page)).toEqual(['weight_kg', 'body_fat_pct', 'smm_kg', 'resting_hr_bpm', 'waist_cm']);
        const saved = await admin.from('metric_layouts').select('client_id, hidden').eq('workspace_id', c.workspaceId);
        // The Apple Health readings are listed but stay off until the coach switches them on.
        expect(saved.data).toEqual([{ client_id: null, hidden: ['vo2_max', ...APPLE_HEALTH_ONLY_KEYS] }]);
      } finally {
        await deleteCoach(admin, c);
      }
    });
  });
}

// Two tests, not one: together they ran ~28 s on CI against the 30 s limit, and a slower page tipped them over.
test('a metric of the coach’s own: added in Customize, logged, charted', async ({ page }) => {
  const c = await newCoach();
  try {
    await signInAs(page, c.email);
    await page.goto(`/clients/${c.clientId}/metrics`);
    // Opened with a tap, as a coach does: Back then closes it and stays on Metrics.
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await sheet(page).getByRole('button', { name: '+ New metric' }).click();
    const form = sheet(page).getByRole('form', { name: 'New metric' });
    await form.getByLabel('Metric name').fill('Hip');
    // Even while the layout for every client is edited, the form starts on This client only (the safer default).
    await expect(form.getByRole('button', { name: 'This client only', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await form.getByRole('button', { name: 'All clients', exact: true }).click();
    await form.getByLabel('Measured as').selectOption('number');
    await form.getByLabel('Unit label').fill('cm');
    await form.getByLabel('Smallest value').fill('40');
    await form.getByLabel('Largest value').fill('200');
    await sheet(page).getByRole('button', { name: 'Add metric' }).click();
    await expect(sheet(page).getByText('Hip added.')).toBeVisible();
    await expect(sheet(page).getByRole('switch', { name: 'Hip' })).toHaveAttribute('aria-checked', 'true');
    await settled(page);
    await page.goBack();
    await expect(sheet(page)).toBeHidden();

    // Log a Hip value: it shows last, in its own unit (never converted).
    await page.getByRole('button', { name: '+ Log metric' }).click();
    const dialog = page.getByRole('dialog', { name: 'Log a metric' });
    await dialog.getByRole('button', { name: 'Hip', exact: true }).click();
    await dialog.getByLabel('Hip').fill('250');
    await dialog.getByRole('button', { name: 'Save hip' }).click();
    await expect(dialog.getByText('Enter a hip between 40.0 and 200.0 cm.')).toBeVisible();
    await dialog.getByLabel('Hip').fill('98.5');
    await dialog.getByRole('button', { name: 'Save hip' }).click();
    await expect(dialog).toBeHidden();
    const hip = cards(page).getByRole('link', { name: /^Hip\s+98\.5\s*cm/ });
    await expect(hip).toBeVisible();
    expect((await cardNames(page)).at(-1)).toMatch(/^custom:/);

    // Its own page: chart, entries.
    await hip.click();
    await expect(page.getByRole('heading', { name: 'Hip', level: 1 })).toBeVisible();
    await expect(page.getByTestId('metric-entries').getByText('98.5 cm', { exact: true })).toBeVisible();
  } finally {
    await deleteCoach(admin, c);
  }
});

test('a layout for one client only: Weight hidden for Cleo leaves the default alone, and back to the default shows it again', async ({ page }) => {
  const c = await newCoach();
  try {
    await signInAs(page, c.email);
    await page.goto(`/clients/${c.clientId}/metrics`);
    // Opened with a tap, as a coach does: Back then closes it and stays on Metrics.
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await sheet(page).getByRole('switch', { name: 'Custom layout for Cleo' }).click();
    await settled(page);
    await sheet(page).getByRole('switch', { name: 'Weight' }).click();
    await settled(page);
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(async () => (await cardNames(page)).includes('weight_kg')).toBe(false);
    const rows = await admin.from('metric_layouts').select('client_id, hidden').eq('workspace_id', c.workspaceId).order('client_id', { nullsFirst: true });
    // Cleo's own layout hides Weight; the default (none saved yet, or one) doesn't.
    const layouts = rows.data?.map((r) => [r.client_id, r.hidden.includes('weight_kg')]) ?? [];
    expect(layouts.filter(([id]) => id !== null)).toEqual([[c.clientId, true]]);
    expect(layouts.filter(([id, hides]) => id === null && hides)).toEqual([]);

    // Back to the default for Cleo: Weight shows again.
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await sheet(page).getByRole('switch', { name: 'Custom layout for Cleo' }).click();
    await expect(sheet(page).getByText('Cleo uses your default layout again.')).toBeVisible();
    await settled(page);
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => cardNames(page)).toContain('weight_kg');
  } finally {
    await deleteCoach(admin, c);
  }
});

test('a metric address that is malformed or not this workspace’s is not found (never an error page)', async ({ page }) => {
  const c = await newCoach();
  try {
    await signInAs(page, c.email);
    // (A broken %-escape such as %E0%A4%A never reaches the page: Next answers it itself, on every route.)
    for (const key of ['custom:nope', 'custom%3A00000000-0000-4000-8000-000000000999', 'steps']) {
      const res = await page.goto(`/clients/${c.clientId}/metrics/body/${key}`);
      expect(res?.status(), key).toBe(404);
    }
  } finally {
    await deleteCoach(admin, c);
  }
});

test('a weight of the coach’s own converts to his units; rename, delete with a confirm, discard, reset', async ({ page }) => {
  // About 23 s on a normal CI machine, over 30 s on a slow one.
  test.slow();
  const c = await newCoach();
  try {
    const lb = await admin.from('profiles').update({ units: 'lb' }).eq('id', c.coachId);
    if (lb.error) throw lb.error;
    await signInAs(page, c.email);
    await page.goto(`/clients/${c.clientId}/metrics?sheet=customize-metrics`);

    // Closing the form with something typed asks first.
    await sheet(page).getByRole('button', { name: '+ New metric' }).click();
    const form = sheet(page).getByRole('form', { name: 'New metric' });
    await form.getByLabel('Metric name').fill('Leg mass');
    await sheet(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(sheet(page).getByRole('group', { name: 'Discard changes?' })).toBeVisible();
    await sheet(page).getByRole('button', { name: 'Keep editing' }).click();

    await form.getByRole('button', { name: 'All clients', exact: true }).click();
    // Measured as Weight: the range is typed in lb and stored in kg.
    await form.getByLabel('Measured as').selectOption('weight');
    await expect(form.getByLabel('Unit label')).toHaveCount(0);
    await form.getByLabel('Smallest value (lb)').fill('10');
    await form.getByLabel('Largest value (lb)').fill('100');
    await sheet(page).getByRole('button', { name: 'Add metric' }).click();
    await expect(sheet(page).getByText('Leg mass added.')).toBeVisible();
    await settled(page);
    const saved = await admin.from('custom_metrics').select('id, kind, unit_label, min, max').eq('workspace_id', c.workspaceId).single();
    expect(saved.data).toMatchObject({ kind: 'weight', unit_label: 'kg', min: 4.535, max: 45.36 });

    // Rename through ⋯.
    await sheet(page).getByRole('button', { name: 'More for Leg mass' }).click();
    await page.getByRole('menuitem', { name: 'Rename…' }).click();
    const rename = sheet(page).getByRole('form', { name: 'Rename Leg mass' });
    await rename.getByLabel('Metric name').fill('Lean leg');
    await rename.getByRole('button', { name: 'Save name' }).click();
    await expect(sheet(page).getByText('Renamed to Lean leg.')).toBeVisible();
    await expect(sheet(page).getByRole('switch', { name: 'Lean leg' })).toBeVisible();
    await page.goBack();

    // Logged in lb, shown in lb, stored in kg.
    await page.getByRole('button', { name: '+ Log metric' }).click();
    const dialog = page.getByRole('dialog', { name: 'Log a metric' });
    await dialog.getByRole('button', { name: 'Lean leg', exact: true }).click();
    await dialog.getByLabel('Lean leg').fill('22');
    await dialog.getByRole('button', { name: 'Save lean leg' }).click();
    await expect(dialog).toBeHidden();
    await expect(cards(page).getByRole('link', { name: /^Lean leg\s+22\.0\s*lb/ })).toBeVisible();
    const value = await admin.from('body_metrics').select('value').eq('client_id', c.clientId).single();
    expect(Number(value.data?.value)).toBeCloseTo(9.979, 3);

    // This client only, then "Reset to my default".
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await sheet(page).getByRole('switch', { name: 'Custom layout for Cleo' }).click();
    await settled(page);
    await sheet(page).getByRole('button', { name: 'Reset to my default' }).click();
    await expect(sheet(page).getByText('Cleo uses your default layout again.')).toBeVisible();
    await settled(page);
    await expect(sheet(page).getByRole('button', { name: 'Reset to my default' })).toHaveCount(0);

    // Delete asks first, says the history is kept, and the tile goes.
    await sheet(page).getByRole('button', { name: 'More for Lean leg' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    const confirm = sheet(page).getByRole('alertdialog', { name: 'Delete Lean leg?' });
    await expect(confirm).toContainText('The values logged so far are kept.');
    await confirm.getByRole('button', { name: 'Delete metric' }).click();
    await expect(sheet(page).getByText('Lean leg deleted. Its history is kept.')).toBeVisible();
    await settled(page);
    await page.goBack();
    await expect.poll(async () => (await cardNames(page)).some((k) => k?.startsWith('custom:'))).toBe(false);
    const after = await admin.from('body_metrics').select('id').eq('client_id', c.clientId);
    expect(after.data).toHaveLength(1);
  } finally {
    await deleteCoach(admin, c);
  }
});
