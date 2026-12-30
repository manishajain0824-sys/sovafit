import { devices, expect, test, webkit, type Page } from '@playwright/test';
import { pickExercise, seedLog, serviceClient, setRow, signInAsCoach, answerBlankExercises, openMoreRow, WEB_URL } from './helpers';

// Coach-added substitutes (spec: docs/superpowers/specs/2026-11-06-substitutes-design.md): the builder adds,
// edits and removes them; the logged workout page says when the client did one.
const admin = serviceClient();

// These specs drive the builder's cards. With the 96 px rail (painter G7) a 1280 px window gives the builder 1104 px, which
// is two panes (1000 px and up, wide-builder.spec.ts); 1120 px keeps it at 944 px, the cards, as 1280 px did with the old menu.
test.use({ viewport: { width: 1120, height: 720 } });
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const createdLogs: string[] = [];

test.afterAll(async () => {
  if (createdLogs.length) await admin.from('workout_logs').delete().in('id', createdLogs);
});

async function pickInDialog(page: import('@playwright/test').Page, exercise: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search exercises').fill(exercise);
  await dialog.getByRole('option', { name: exercise, exact: true }).click();
  await dialog.getByRole('button', { name: 'Add to workout', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('add a substitute to an exercise and to a superset exercise, edit its sets, save, reload and remove it', async ({ page }) => {
  test.slow(); // long multi-step flow; timed out at 30 s on a slow CI runner (6 Dec)
  const name = `Back ${unique()}`;
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(name);

  await pickExercise(page, '+ Exercise', 'Barbell Squat');
  await setRow(page, 'Barbell Squat', 'set 1').getByLabel('Weight (kg)').fill('60');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add a set to Barbell Squat' }).click();
  await page.getByRole('button', { name: 'Add a substitute for Barbell Squat' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a substitute for Barbell Squat' })).toBeVisible();
  await pickInDialog(page, 'Barbell Deadlift');

  // The picker no longer offers the planned exercise or a substitute it already has.
  await page.getByRole('button', { name: 'Add a substitute for Barbell Squat' }).click();
  const again = page.getByRole('dialog', { name: 'Add a substitute for Barbell Squat' });
  await again.getByLabel('Search exercises').fill('Squat');
  await expect(again.getByRole('option', { name: 'Bodyweight Squat', exact: true })).toBeVisible();
  await expect(again.getByRole('option', { name: 'Barbell Squat', exact: true })).toHaveCount(0);
  await again.getByLabel('Search exercises').fill('Deadlift');
  await expect(again.getByRole('option', { name: 'Barbell Deadlift', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(again).toBeHidden();

  const sub = page.getByRole('group', { name: 'Substitute: Barbell Deadlift' });
  await expect(sub.getByText('Or do this instead')).toBeVisible();
  // Collapsed by default; its sets are a copy of the squat's.
  const subSet1 = setRow(page, 'Barbell Deadlift (substitute)', 'set 1');
  await expect(subSet1).toBeHidden();
  await sub.getByRole('button', { name: 'Edit sets' }).click();
  await expect(subSet1.getByLabel('Weight (kg)')).toHaveValue('60');
  await expect(setRow(page, 'Barbell Deadlift (substitute)', 'set 3')).toBeVisible();
  await subSet1.getByLabel('Weight (kg)').fill('80');
  await page.getByRole('button', { name: 'Add a set to substitute Barbell Deadlift' }).click();
  await expect(setRow(page, 'Barbell Deadlift (substitute)', 'set 4')).toBeVisible();
  // The planned exercise is untouched.
  await expect(setRow(page, 'Barbell Squat', 'set 1').getByLabel('Weight (kg)')).toHaveValue('60');
  await expect(setRow(page, 'Barbell Squat', 'set 4')).toHaveCount(0);

  // Inside a superset too.
  await page.getByRole('button', { name: '+ Exercise', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Add exercises' });
  for (const ex of ['Pushups', 'Pullups']) {
    await picker.getByLabel('Search exercises').fill(ex);
    await picker.getByRole('option', { name: ex, exact: true }).click();
  }
  await picker.getByRole('button', { name: 'Add 2 exercises' }).click();
  await page.getByRole('button', { name: 'Superset Pushups with Pullups' }).click();
  await page.getByRole('button', { name: 'Add a substitute for Pullups' }).click();
  await pickInDialog(page, 'Cable Crossover');
  await expect(page.getByRole('group', { name: 'Substitute: Cable Crossover' })).toBeVisible();

  // A pick-one group's options get no substitutes.
  await openMoreRow(page, 'Pick one');
  const choice = page.getByRole('dialog', { name: 'Add a pick-one group' });
  for (const ex of ['Bodyweight Squat', 'Butterfly']) {
    await choice.getByLabel('Search exercises').fill(ex);
    await choice.getByRole('option', { name: ex, exact: true }).click();
  }
  await choice.getByRole('button', { name: /^Add 2 exercises/ }).click();
  await expect(page.getByRole('button', { name: 'Add a substitute for Butterfly' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Save workout' }).click();
  await answerBlankExercises(page);
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('status').filter({ hasText: '✓ Saved' })).toBeVisible();

  await page.reload();
  const reloaded = page.getByRole('group', { name: 'Substitute: Barbell Deadlift' });
  await expect(reloaded.getByText('Or do this instead')).toBeVisible();
  await reloaded.getByRole('button', { name: 'Edit sets' }).click();
  await expect(setRow(page, 'Barbell Deadlift (substitute)', 'set 1').getByLabel('Weight (kg)')).toHaveValue('80');
  await expect(setRow(page, 'Barbell Deadlift (substitute)', 'set 4')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Substitute: Cable Crossover' })).toBeVisible();

  // Remove one and save: it stays gone.
  await page.getByRole('button', { name: 'Remove substitute Cable Crossover' }).click();
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByRole('status').filter({ hasText: '✓ Saved' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('group', { name: 'Substitute: Barbell Deadlift' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Substitute: Cable Crossover' })).toHaveCount(0);

  const id = page.url().split('/').pop()!;
  await admin.from('workouts').delete().eq('id', id);
});

// The substitute's own card (approved 29 Dec). SUBSTITUTE_SHOTS=<folder> also saves Light and Dark screenshots at phone,
// iPad and desktop sizes, and taps the two buttons in a WebKit iPad (needs `playwright install webkit`).
const SHOTS = process.env.SUBSTITUTE_SHOTS;

/** The substitute's card: on an iPhone inside the exercise's own screen, below 900 px inside the unfolded card. */
async function substituteCard(page: Page) {
  await expect(page.getByLabel('Workout name')).toBeVisible();
  const folded = page.getByRole('button', { name: /^Barbell Squat: / }).first();
  if ((await folded.isVisible()) && (await folded.getAttribute('aria-expanded')) !== 'true') await folded.click();
  const card = page.getByRole('group', { name: 'Substitute: Barbell Deadlift' });
  await expect(card).toBeVisible();
  return card;
}

test('the substitute has its own card, with Edit sets and Remove', async ({ page }) => {
  test.slow();
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(`Card ${unique()}`);
  await pickExercise(page, '+ Exercise', 'Barbell Squat');
  const first = setRow(page, 'Barbell Squat', 'set 1');
  await first.getByLabel('Weight (kg)').fill('60');
  await first.getByLabel('Reps', { exact: true }).fill('12');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add a set to Barbell Squat' }).click();
  await page.getByRole('button', { name: 'Add a substitute for Barbell Squat' }).click();
  await pickInDialog(page, 'Barbell Deadlift');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await answerBlankExercises(page);
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  const url = page.url();

  try {
    const card = await substituteCard(page);
    await expect(card.getByText('Or do this instead')).toBeVisible();
    await expect(card.getByText('3 × 12 @ 60 kg')).toBeVisible();
    const name = card.getByText('Barbell Deadlift', { exact: true });
    await expect(name).toHaveCSS('font-size', '18px');
    await expect(name).toHaveCSS('font-weight', '800');
    for (const name of ['Edit sets', 'Remove substitute Barbell Deadlift']) {
      expect((await card.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // The swap icon's box is filled with the plain card colour, so it stands out from the card's soft gradient.
    const tile = card.locator('span[aria-hidden="true"]').first();
    const cardColour = await tile.evaluate((el) => {
      const probe = el.appendChild(document.createElement('i'));
      probe.style.backgroundColor = 'var(--ct-card)';
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
    expect(cardColour).not.toBe('rgba(0, 0, 0, 0)');
    await expect(tile).toHaveCSS('background-color', cardColour);
    if (!SHOTS) return;

    // A scheme change reloads the page; added sets aren't saved, so leaving is accepted.
    page.on('dialog', (d) => void d.accept());
    const sizes = { phone: { width: 390, height: 844 }, ipad: { width: 820, height: 1180 }, desktop: { width: 1280, height: 800 } };
    for (const [size, viewport] of Object.entries(sizes)) {
      for (const scheme of ['light', 'dark']) {
        await page.setViewportSize(viewport);
        await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: WEB_URL }]);
        await page.goto(url);
        const shown = await substituteCard(page);
        await shown.scrollIntoViewIfNeeded();
        await shown.screenshot({ path: `${SHOTS}/substitute-${size}-${scheme}.png` });
        await shown.getByRole('button', { name: 'Edit sets' }).click();
        await expect(shown.getByRole('button', { name: 'Hide sets' })).toBeVisible();
        expect(await shown.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        await shown.screenshot({ path: `${SHOTS}/substitute-${size}-${scheme}-open.png` });
        if (size !== 'phone') continue;

        // The phone editor's column names stick while the sets scroll under them: a row's values sit behind the words.
        for (let i = 0; i < 7; i++) await shown.getByRole('button', { name: 'Add a set to substitute Barbell Deadlift' }).click();
        const header = shown.getByText('Weight (kg)', { exact: true }).locator('..');
        const row = setRow(page, 'Barbell Deadlift (substitute)', 'set 3');
        await row.evaluate((el, head) => {
          let body = el.parentElement!;
          while (getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!;
          const r = el.getBoundingClientRect();
          body.scrollTop += r.top + r.height / 2 - (body.getBoundingClientRect().top + head.getBoundingClientRect().height / 2);
        }, await header.elementHandle());
        const [h, r] = [(await header.boundingBox())!, (await row.boundingBox())!];
        expect(r.y).toBeLessThan(h.y + h.height);
        expect(r.y + r.height).toBeGreaterThan(h.y);
        await page.screenshot({ path: `${SHOTS}/substitute-${size}-${scheme}-stuck.png` });
      }
    }

    // Safari doesn't focus a tapped button, so both buttons are tapped in a WebKit iPad too.
    const safari = await webkit.launch();
    try {
      const context = await safari.newContext({ ...devices['iPad (gen 7)'], baseURL: test.info().project.use.baseURL ?? WEB_URL });
      const ipad = await context.newPage();
      await signInAsCoach(ipad);
      await ipad.goto(url);
      const tapped = await substituteCard(ipad);
      await tapped.getByRole('button', { name: 'Edit sets' }).tap();
      await expect(tapped.getByRole('button', { name: 'Hide sets' })).toBeVisible();
      await tapped.getByRole('button', { name: 'Remove substitute Barbell Deadlift' }).tap();
      await expect(ipad.getByRole('group', { name: 'Substitute: Barbell Deadlift' })).toHaveCount(0);
    } finally {
      await safari.close();
    }
  } finally {
    await admin.from('workouts').delete().eq('id', url.split('/').pop()!);
  }
});

test('the logged workout page says when the client did the substitute', async ({ page }) => {
  const users = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (users.error) throw users.error;
  const client = users.data.users.find((u) => u.email === 'client@demo.local')!;
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  const name = `Substituted ${unique()}`;
  const startedAt = new Date(Date.now() - 100 * 60_000).toISOString();
  // The client did Barbell Squat in place of the planned Barbell Deadlift.
  const logId = await seedLog(admin, {
    workspaceId: ws.data.id, clientId: client.id, name, startedAt, finishedAt: new Date(Date.now() - 50 * 60_000).toISOString(),
    swappedFrom: 'Barbell Deadlift',
  });
  createdLogs.push(logId);
  const ids = await admin.from('exercises').select('id, name').in('name', ['Barbell Deadlift', 'Barbell Squat']).is('workspace_id', null);
  if (ids.error) throw ids.error;
  const idOf = (n: string) => ids.data.find((e) => e.name === n)!.id;
  const subId = crypto.randomUUID();
  const target = { repsMin: 8, repsMax: 8, weightKg: 60, durationS: null, distanceM: null, toFailure: false, restSeconds: 90 };
  const up = await admin
    .from('log_exercises')
    .update({
      substitute_id: subId,
      substitute_options: [
        { substituteId: null, exerciseId: idOf('Barbell Deadlift'), exerciseName: 'Barbell Deadlift', trackingType: 'weight_reps', sets: [{ setType: 'normal', target }] },
        { substituteId: subId, exerciseId: idOf('Barbell Squat'), exerciseName: 'Barbell Squat', trackingType: 'weight_reps', sets: [{ setType: 'normal', target }] },
      ],
    })
    .eq('log_id', logId);
  if (up.error) throw up.error;

  await signInAsCoach(page);
  await page.goto(`/clients/${client.id}/logs/${logId}`);
  await expect(page.getByText('Did the substitute: Barbell Squat (planned Barbell Deadlift)')).toBeVisible();
  await expect(page.getByText('Swapped from Barbell Deadlift')).toHaveCount(0);
});
