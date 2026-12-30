import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { addDays, browserToday, demoWorkspace, freshClient, seedLibraryWorkout, unique } from './assign-helpers';
import { dayTile, openDay, seedLog, serviceClient, signInAsCoach } from './helpers';

// Client › Training calendar (drawing r7, Dec 2026): it opens on 1 week with today picked. Three cards: the days, the
// selected day with its workouts, and the week in numbers. The same on a phone, an iPad and a computer; nothing hides
// behind a bar. Each test makes its own client.

const admin = serviceClient();
const created: string[] = [];
const libraryIds: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.length === 0) return;
  await admin.from('workout_logs').delete().in('client_id', created);
  await admin.from('workouts').delete().in('client_id', created);
  if (libraryIds.length) await admin.from('workouts').delete().in('id', libraryIds);
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];

async function newClient(first: string): Promise<{ id: string; firstName: string }> {
  const id = await freshClient(admin, workspaceId, first, `Compact${unique().slice(-6)}`);
  created.push(id);
  return { id, firstName: first };
}

async function plan(clientId: string, date: string, name: string): Promise<string> {
  const r = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: date, name }).select('id').single();
  if (r.error) throw r.error;
  return r.data.id;
}

async function done(clientId: string, date: string, name: string): Promise<{ workoutId: string; logId: string }> {
  const workoutId = await plan(clientId, date, name);
  const logId = await seedLog(admin, { workspaceId, clientId, name, plannedWorkoutId: workoutId, startedAt: `${date}T09:00:00Z`, loggedBy: clientId });
  return { workoutId, logId };
}

const viewSwitch = (page: Page) => page.getByRole('navigation', { name: 'Calendar view' });
const selectedDay = (page: Page, date: string) => page.locator(`[data-selected-day="${date}"]`);
const summary = (page: Page) => page.getByTestId('week-summary');

test.describe('phone', () => {
  test.use({ ...iphone13, viewport: { width: 390, height: 844 } });

  test('opens on 1 week with today picked, every control a full tap target; the view picked is remembered', async ({ page }) => {
    test.slow();
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Maya');
    const name = `Push ${unique()}`;
    const workoutId = await plan(client.id, today, name);
    await page.goto(`/clients/${client.id}/training`);

    await expect(viewSwitch(page).getByRole('link', { name: '1 week', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-date]')).toHaveCount(7);
    await expect(dayTile(page, today)).toHaveAttribute('aria-pressed', 'true');
    await expect(dayTile(page, today)).toHaveAccessibleName(/, Planned$/);
    const day = selectedDay(page, today);
    await expect(day.getByText(name, { exact: true })).toBeVisible();
    await expect(summary(page)).toContainText('0 of 1 workout done');
    // The bar and the two cards of before are gone.
    await expect(page.getByRole('button', { name: /(Show|Hide) calendar$/ })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Last and next workout' })).toHaveCount(0);

    const open = day.getByRole('link', { name: `Open: ${name}`, exact: true });
    await expect(open).toHaveAttribute('href', `/clients/${client.id}/workouts/${workoutId}`);
    const log = day.getByRole('link', { name: `Log session: ${name}`, exact: true });
    await expect(log).toHaveAttribute('href', `/clients/${client.id}/log/${workoutId}`);
    for (const target of [open, log, dayTile(page, today), day.getByRole('button', { name: `Options for ${name}`, exact: true })]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

    // Picking another view is remembered for next time.
    await viewSwitch(page).getByRole('link', { name: '2 weeks', exact: true }).click();
    await expect(page.locator('[data-date]')).toHaveCount(14);
    await page.goto(`/clients/${client.id}/training`);
    await expect(page.locator('[data-date]')).toHaveCount(14);
    await expect(dayTile(page, today)).toHaveAttribute('aria-pressed', 'true');
  });

  test('a missed and a done workout: their day says so, and so does the week summary', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Mona');
    const tag = unique();
    // Both on last week's days, so the numbers don't depend on today's weekday.
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
    const monday = addDays(today, -6 - weekday);
    const { logId } = await done(client.id, monday, `Pull ${tag}`);
    await plan(client.id, addDays(monday, 2), `Legs ${tag}`);
    await page.goto(`/clients/${client.id}/training?view=1w&from=${monday}`);

    await expect(dayTile(page, monday)).toHaveAccessibleName(/, Done$/);
    await expect(dayTile(page, addDays(monday, 2))).toHaveAccessibleName(/, Missed$/);
    await expect(summary(page)).toContainText('1 of 2 workouts done');
    await expect(summary(page)).toContainText('1 missed');
    const first = await openDay(page, monday);
    await expect(first.getByRole('link', { name: `View: Pull ${tag}`, exact: true })).toHaveAttribute('href', `/clients/${client.id}/logs/${logId}`);
    const missed = await openDay(page, addDays(monday, 2));
    await expect(missed.getByText('Missed', { exact: true })).toBeVisible();
    await expect(missed.getByRole('link', { name: `Log session: Legs ${tag}`, exact: true })).toBeVisible();
    // A past day takes no new workouts.
    await expect(missed.getByRole('button', { name: /^Add workout to / })).toHaveCount(0);
  });

  test('Open, then the workout page\'s back link, comes back to the calendar', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Olga');
    const name = `Arms ${unique()}`;
    const id = await plan(client.id, today, name);
    await page.goto(`/clients/${client.id}/training`);
    await selectedDay(page, today).getByRole('link', { name: `Open: ${name}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/workouts/${id}$`));
    await page.getByRole('link', { name: /'s calendar$/ }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/training`));
    await expect(viewSwitch(page)).toBeVisible();
    await expect(selectedDay(page, today).getByText(name, { exact: true })).toBeVisible();
  });

  test('the first workout added to a day shows on the day and in the week summary', async ({ page }) => {
    test.slow();
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Fay');
    const name = `First ${unique()}`;
    libraryIds.push(await seedLibraryWorkout(admin, workspaceId, name));
    await page.goto(`/clients/${client.id}/training`);
    await (await openDay(page, today)).getByRole('button', { name: /^Add workout to / }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a workout' });
    await dialog.getByLabel('Search workouts').fill(name);
    await dialog.getByRole('button', { name, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`Added ${name} to`)).toBeVisible();
    await expect(selectedDay(page, today).getByText(name, { exact: true })).toBeVisible();
    await expect(dayTile(page, today)).toHaveAccessibleName(/, Planned$/);
    await expect(summary(page)).toContainText('0 of 1 workout done');
  });

  test('today with nothing on it offers the next workout; a client with no workouts sees how to start', async ({ page }) => {
    test.slow();
    await signInAsCoach(page);
    const today = await browserToday(page);
    const tag = unique();

    // Two days on can be next week: the row goes there too.
    const planned = await newClient('Nina');
    await plan(planned.id, addDays(today, 2), `Plan ${tag}`);
    await page.goto(`/clients/${planned.id}/training`);
    const empty = selectedDay(page, today);
    await expect(empty.getByText('No workouts', { exact: true })).toBeVisible();
    await expect(async () => {
      if (await empty.isVisible()) await empty.getByRole('button', { name: /^Next: / }).click({ timeout: 1000 });
      await expect(selectedDay(page, addDays(today, 2)).getByText(`Plan ${tag}`, { exact: true })).toBeVisible({ timeout: 2000 });
    }).toPass();

    // Only history: no next workout to offer.
    const history = await newClient('Hana');
    await done(history.id, addDays(today, -3), `Old ${tag}`);
    await page.goto(`/clients/${history.id}/training`);
    await expect(selectedDay(page, today).getByText('No workouts', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Next: / })).toHaveCount(0);

    // No workouts at all: how to start, and the calendar.
    const none = await newClient('Zoe');
    await page.goto(`/clients/${none.id}/training`);
    await expect(page.getByRole('heading', { name: `Nothing on ${none.firstName}'s calendar yet` })).toBeVisible();
    await expect(viewSwitch(page)).toBeVisible();
    await expect(summary(page)).toContainText('Nothing planned this week');
  });
});

test.describe('iPad', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test('the selected day and the week summary sit side by side under the days', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Ida');
    const name = `Chest ${unique()}`;
    await plan(client.id, today, name);
    await page.goto(`/clients/${client.id}/training`);
    // Wider tiles name the workout.
    await expect(dayTile(page, today).getByText(name, { exact: true })).toBeVisible();
    const tile = (await dayTile(page, today).boundingBox())!;
    const day = (await selectedDay(page, today).boundingBox())!;
    const week = (await summary(page).boundingBox())!;
    expect(day.y).toBeGreaterThan(tile.y + tile.height - 1);
    expect(Math.abs(week.y - day.y)).toBeLessThanOrEqual(1);
    expect(week.x).toBeGreaterThanOrEqual(day.x + day.width);
  });
});

// The words of a day's name that are split over two lines, or stick out of the name's box while there was still room to
// shrink (at the 11 px floor a too-long word is cut with "…").
const brokenWords = (label: Locator) =>
  label.evaluate((el) => {
    const text = el.firstChild as Text;
    const box = el.getBoundingClientRect();
    const floor = parseFloat(getComputedStyle(el).fontSize) <= 11;
    return [...text.data.matchAll(/\S+/g)]
      .filter((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const lines = [...range.getClientRects()];
        // A word cut with "…" reports two boxes on its one line, so lines are counted by their tops.
        return new Set(lines.map((line) => Math.round(line.top))).size !== 1 || (!floor && (lines[0]!.left < box.left - 1 || lines[0]!.right > box.right + 1));
      })
      .map((word) => word[0]);
  });

const VIEWS = [['1 week', 7], ['2 weeks', 14], ['4 weeks', 28], ['Month', 0]] as const;

test('day names break between words only in every view; a word wider than its day shrinks, then is cut at 11 px', async ({ page }) => {
  test.slow();
  await signInAsCoach(page);
  const today = await browserToday(page);
  const client = await newClient('Noor');
  const name = 'Wednesday - Cardiovascular Conditioning Work';
  await plan(client.id, today, name);
  await page.goto(`/clients/${client.id}/training`);
  // iPad (upright and sideways) and computer show the names; a phone does not, and never scrolls sideways.
  for (const width of [744, 820, 1180, 1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const [view, days] of VIEWS) {
      await viewSwitch(page).getByRole('link', { name: view, exact: true }).click();
      await expect(viewSwitch(page).getByRole('link', { name: view, exact: true })).toHaveAttribute('aria-current', 'page');
      if (days) await expect(page.locator('[data-date]')).toHaveCount(days);
      const label = dayTile(page, today).getByText(name, { exact: true });
      if (width < 600) {
        await expect(label).toBeHidden();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      } else {
        await expect(label).toBeVisible();
        await expect.poll(() => brokenWords(label), { message: `split words, or cut above 11 px, at ${width} px, ${view}` }).toEqual([]);
      }
    }
  }
});

for (const scheme of ['light', 'dark'] as const) {
  for (const [kind, name] of [['a long word', 'Cardiorespiratory'], ['a real name', 'Corrective - Priya'], ['a long name', 'Lower body strength and conditioning with mobility and breathing work']] as const) {
    test(`${scheme}, ${kind}: names stay 11 px or more and the card's buttons stay inside it`, async ({ page }) => {
      test.slow();
      await signInAsCoach(page);
      // The coach site's Appearance is a cookie, not the device's setting.
      await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: page.url() }]);
      const today = await browserToday(page);
      const client = await newClient('Ines');
      await plan(client.id, today, name);
      await page.goto(`/clients/${client.id}/training`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      for (const width of [600, 768, 820, 1024, 1280]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const [view, days] of VIEWS) {
          await viewSwitch(page).getByRole('link', { name: view, exact: true }).click();
          await expect(viewSwitch(page).getByRole('link', { name: view, exact: true })).toHaveAttribute('aria-current', 'page');
          if (days) await expect(page.locator('[data-date]')).toHaveCount(days);
          const at = `${width} px, ${view}`;
          const tile = dayTile(page, today);
          const label = tile.getByText(name, { exact: true });
          await expect(label).toBeVisible();
          await expect(tile).toHaveAttribute('title', name);
          await expect(tile).toHaveAccessibleName(new RegExp(`, ${name}, Planned$`));
          await expect.poll(() => brokenWords(label), { message: `split words, or cut above 11 px, at ${at}` }).toEqual([]);
          const shape = await label.evaluate((el) => {
            const css = getComputedStyle(el);
            return { size: parseFloat(css.fontSize), lines: el.clientHeight / parseFloat(css.lineHeight), cut: css.textOverflow };
          });
          expect(shape.size, at).toBeGreaterThanOrEqual(11);
          expect(shape.lines, at).toBeLessThan(3.5);
          expect(shape.cut, at).toBe('ellipsis');
          expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `sideways scroll at ${at}`).toBeLessThanOrEqual(0);
          await page.screenshot({ path: test.info().outputPath(`cal-${width}-${view.replace(' ', '')}-${scheme}.png`) });
        }
        const card = selectedDay(page, today);
        await expect(card.getByText(name, { exact: true })).toBeVisible();
        const box = (await card.locator('[data-calendar-card]').boundingBox())!;
        for (const button of [card.getByRole('link', { name: `Open: ${name}`, exact: true }), card.getByRole('link', { name: `Log session: ${name}`, exact: true }), card.getByRole('button', { name: `Options for ${name}`, exact: true })]) {
          const b = (await button.boundingBox())!;
          expect(b.x, `${width} px`).toBeGreaterThanOrEqual(box.x);
          expect(b.x + b.width, `${width} px`).toBeLessThanOrEqual(box.x + box.width);
          expect(b.y + b.height, `${width} px`).toBeLessThanOrEqual(box.y + box.height);
          expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth), `words inside their button at ${width} px`).toBeLessThanOrEqual(0);
        }
        // On an upright iPad they still fit one row (Log session gives up a little padding, as before): no second row.
        if (width === 768) {
          const rows = await Promise.all([`Open: ${name}`, `Log session: ${name}`].map(async (label) => (await card.getByRole('link', { name: label, exact: true }).boundingBox())!.y));
          rows.push((await card.getByRole('button', { name: `Options for ${name}`, exact: true }).boundingBox())!.y);
          expect(new Set(rows.map(Math.round)).size).toBe(1);
        }
      }
    });
  }
}
