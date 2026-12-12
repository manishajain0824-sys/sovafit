import { expect, test, type Page } from '@playwright/test';
import { deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// Library > Calculators: the list, skinfold body fat and VO2 max (Rockport walk). The math is unit-tested in
// packages/shared; here: the pages work at phone, iPad and desktop sizes, inline errors are announced, the unit switch
// converts, and "Save to a client" lands the value in the client's Metrics through the existing metrics action.
const admin = serviceClient();

async function noSidewaysScroll(page: Page) {
  const [sw, w] = await page.evaluate(() => [document.scrollingElement!.scrollWidth, innerWidth]);
  expect(sw).toBeLessThanOrEqual(w + 1);
}

const box = (page: Page, name: string | RegExp) => page.getByRole('textbox', { name });
const result = (page: Page) => page.locator('[data-calc-result]');
/** Opens a calculator and waits for React to take over its form (a tap before that is lost). */
async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('form[data-hydrated]')).toBeVisible();
}

async function fillBodyFatMan(page: Page) {
  await page.getByRole('radiogroup', { name: 'Sex' }).getByRole('radio', { name: 'Male', exact: true }).check();
  await box(page, 'Age (years)').fill('30');
  await box(page, 'Chest (mm)').fill('15');
  await box(page, 'Abdomen (mm)').fill('25');
  await box(page, 'Thigh (mm)').fill('20');
}

for (const size of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'iPad portrait', width: 820, height: 1180 },
  { name: 'iPad landscape', width: 1180, height: 820 },
  { name: 'desktop', width: 1440, height: 900 },
] as const) {
  test(`${size.name}: the Calculators list opens each calculator and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await signInAsCoach(page);
    await page.goto('/calculators');
    await expect(page.getByRole('heading', { level: 1, name: 'Calculators' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Library sections' }).getByRole('link', { name: 'Calculators' })).toHaveAttribute('aria-current', 'page');
    const rows = page.getByRole('list', { name: 'Calculators' }).getByRole('link');
    await expect(rows).toHaveCount(3);
    await noSidewaysScroll(page);
    await rows.filter({ hasText: 'Body fat' }).click();
    await expect(page).toHaveURL(/\/calculators\/body-fat$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Body fat (skinfolds)' })).toBeVisible();
    await noSidewaysScroll(page);
    await page.getByRole('link', { name: 'Back to Calculators' }).click();
    await page.getByRole('list', { name: 'Calculators' }).getByRole('link').filter({ hasText: 'VO2 max' }).click();
    await expect(page).toHaveURL(/\/calculators\/vo2-max$/);
    await noSidewaysScroll(page);
  });
}

test('body fat: Jackson–Pollock 3-site gives 17.9 %, Fitness, with fat and lean mass; errors show inline', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await open(page, '/calculators/body-fat');
  await expect(result(page).locator('[data-calc-waiting]')).toHaveText('Fill in sex, age and every skinfold to see body fat.');
  // Women's 3 sites differ from men's.
  await page.getByRole('radiogroup', { name: 'Sex' }).getByRole('radio', { name: 'Female', exact: true }).check();
  await expect(box(page, 'Triceps (mm)')).toBeVisible();
  await expect(box(page, 'Suprailiac (mm)')).toBeVisible();
  await fillBodyFatMan(page);
  await expect(box(page, 'Triceps (mm)')).toHaveCount(0);
  for (const name of ['Age (years)', 'Chest (mm)']) await expect(box(page, name)).toHaveAttribute('inputmode', 'decimal');
  await expect(result(page)).toContainText('17.9');
  await expect(result(page)).toContainText(/Fitness\s*· ACE chart for men/);
  // The method sits in a closed "How it's calculated" at the bottom.
  const how = result(page).locator('details');
  await expect(how).not.toHaveAttribute('open');
  await how.locator('summary').click();
  await expect(how).toContainText('Jackson–Pollock 3-site');
  await expect(how).toContainText('Sum of skinfolds 60.0 mm');
  await expect(result(page)).toContainText('An estimate');

  // Weight (coach's unit is kg) gives fat and lean mass; the switch converts the typed weight.
  await box(page, /^Weight/).fill('80');
  await expect(result(page)).toContainText('14.4 kg');
  await expect(result(page)).toContainText('65.6 kg');
  await page.getByRole('radiogroup', { name: 'Weight unit' }).getByRole('radio', { name: 'lb', exact: true }).check();
  await expect(box(page, /^Weight/)).toHaveValue('176.4');
  await expect(result(page)).toContainText('31.7 lb');

  // An out-of-range fold: an inline error (role=alert) tied to the box, and no result.
  await box(page, 'Thigh (mm)').fill('0');
  await box(page, 'Thigh (mm)').blur();
  const thighError = page.getByRole('alert').filter({ hasText: 'Thigh must be 1–80 mm.' });
  await expect(thighError).toBeVisible();
  await expect(box(page, 'Thigh (mm)')).toHaveAttribute('aria-invalid', 'true');
  await expect(result(page)).not.toContainText('17.9');
  await expect(result(page).locator('[data-calc-waiting]')).toHaveText('Fix the highlighted fields to see the result: thigh.');
  await expect(page.getByRole('button', { name: /^Save to/ })).toHaveAttribute('aria-disabled', 'true');

  // 7-site asks for seven folds.
  await page.getByRole('combobox', { name: 'Method' }).selectOption('jp7');
  for (const site of ['Chest', 'Midaxillary', 'Triceps', 'Subscapular', 'Abdomen', 'Suprailiac', 'Thigh']) await expect(box(page, `${site} (mm)`)).toBeVisible();
  await page.getByRole('combobox', { name: 'Method' }).selectOption('dw4');
  for (const site of ['Triceps', 'Biceps', 'Subscapular', 'Suprailiac']) await expect(box(page, `${site} (mm)`)).toBeVisible();
});

test('VO2 max: Omni’s example (man, 32, 78 kg, 16:10, 120 bpm) gives 42.0, Good; the unit switch keeps it', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await signInAsCoach(page);
  await open(page, '/calculators/vo2-max');
  await page.getByRole('radiogroup', { name: 'Sex' }).getByRole('radio', { name: 'Male', exact: true }).check();
  await box(page, 'Age (years)').fill('32');
  await box(page, 'Weight (kg)').fill('78');
  await box(page, 'Minutes').fill('16');
  await box(page, 'Seconds').fill('10');
  await box(page, 'Heart rate at the finish (bpm)').fill('120');
  await expect(result(page)).toContainText('42.0');
  await expect(result(page)).toContainText(/Good\s*· Cooper Institute norms, men 30–39/);
  await expect(result(page)).toContainText('Rockport 1-mile walk test');
  await page.getByRole('radiogroup', { name: 'Weight unit' }).getByRole('radio', { name: 'lb', exact: true }).check();
  await expect(box(page, 'Weight (lb)')).toHaveValue('172.0');
  await expect(result(page)).toContainText('42.0');

  // At the range edge, switching units keeps a valid weight valid (30 kg → 66.1 lb → 30.0 kg).
  await box(page, 'Weight (lb)').fill('');
  await page.getByRole('radiogroup', { name: 'Weight unit' }).getByRole('radio', { name: 'kg', exact: true }).check();
  await box(page, 'Weight (kg)').fill('30');
  await page.getByRole('radiogroup', { name: 'Weight unit' }).getByRole('radio', { name: 'lb', exact: true }).check();
  await expect(box(page, 'Weight (lb)')).toHaveValue('66.1');
  await box(page, 'Weight (lb)').blur();
  await expect(box(page, 'Weight (lb)')).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('radiogroup', { name: 'Weight unit' }).getByRole('radio', { name: 'kg', exact: true }).check();
  await expect(box(page, 'Weight (kg)')).toHaveValue('30.0');
  await expect(result(page).locator('[data-calc-waiting]')).toHaveCount(0);

  await box(page, 'Heart rate at the finish (bpm)').fill('300');
  await box(page, 'Heart rate at the finish (bpm)').blur();
  await expect(page.getByRole('alert').filter({ hasText: 'Heart rate must be 60–220 bpm.' })).toBeVisible();
  await expect(result(page).locator('[data-calc-waiting]')).toHaveText('Fix the highlighted fields to see the result: heart rate.');
  // Save is held back, with its reason.
  await expect(page.getByRole('button', { name: /^Save to/ })).toHaveAttribute('aria-disabled', 'true');
});

test('Save to a client puts the result in their Metrics as a coach entry on the date measured', async ({ page }) => {
  const c = await newCoachWithClient(admin, 'Calc');
  try {
    const u = await admin.from('profiles').update({ units: 'kg' }).eq('id', c.coachId);
    if (u.error) throw u.error;
    // Age gate (8 Dec 2026): the picked client's age comes from their date of birth.
    const dob = await admin.from('profiles').update({ date_of_birth: '1990-01-01' }).eq('id', c.clientId);
    if (dob.error) throw dob.error;
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAs(page, c.email);
    await open(page, '/calculators/body-fat');
    await fillBodyFatMan(page);
    await expect(result(page)).toContainText('17.9');

    await page.getByRole('button', { name: /^Save to/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pick a client to save to.' })).toBeVisible();

    const picker = page.getByRole('combobox', { name: 'Client' });
    await picker.click();
    await page.getByRole('option', { name: c.clientName }).click();
    await expect(page.getByTestId('calc-client-age')).toHaveText(/ is \d{2}, from their date of birth\./);
    const date = page.getByLabel('Date measured');
    const measuredOn = await page.evaluate(() => {
      const d = new Date(Date.now() - 3 * 86_400_000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    await date.fill(measuredOn);
    await page.getByRole('button', { name: 'Save to Cleo’s Metrics' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Body fat 17.9 % saved for' })).toBeVisible();

    const rows = await admin.from('body_metrics').select('metric_key, value, measured_on, source, entered_by_role').eq('client_id', c.clientId);
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([{ metric_key: 'body_fat_pct', value: 17.9, measured_on: measuredOn, source: 'manual', entered_by_role: 'coach' }]);

    await page.getByRole('link', { name: /^Open Cleo/ }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${c.clientId}/metrics`));
    await expect(page.getByRole('list', { name: 'Body metrics' })).toContainText('17.9');
  } finally {
    await deleteCoach(admin, c);
  }
});
