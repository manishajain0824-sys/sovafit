import { devices, expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { browserToday, demoWorkspace, freshClient, seedLibraryWorkout, unique } from './assign-helpers';
import { seedSectionedWorkout, serviceClient, signInAsCoach } from './helpers';

// Sheets on the coach site, on a phone, by touch: the Finish sheet follows a pull down and closes; other sheets close
// with a quick flick. Taps inside never close; scrolling never closes; unsaved changes still ask. Real touch events
// (Chrome DevTools Input.dispatchTouchEvent), iPhone 13 size. Set SHEET_PULL_SHOTS=1 to save the check pictures.

const admin = serviceClient();
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
const created = { clients: [] as string[], workouts: [] as string[] };
let workspaceId: string;
const SHOTS = process.env.SHEET_PULL_SHOTS ? join(homedir(), 'sovafit-ops/checks/sheet-pull-close') : null;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});
test.afterAll(async () => {
  if (created.workouts.length) {
    await admin.from('workout_logs').delete().in('workout_id', created.workouts);
    await admin.from('workouts').delete().in('id', created.workouts);
  }
  for (const id of created.clients) await admin.auth.admin.deleteUser(id);
});
test.use({ ...iphone13 });

type Pt = { x: number; y: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A finger: down at `from`, moves to `to` in `steps` over `ms`, optionally holds, then up (or cancel). */
async function finger(cdp: CDPSession, from: Pt, to: Pt, ms: number, o: { hold?: () => Promise<void>; end?: 'up' | 'cancel'; steps?: number } = {}) {
  const steps = o.steps ?? 8;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= steps; i++) {
    await sleep(ms / steps);
    const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
  }
  if (o.hold) await o.hold();
  await cdp.send('Input.dispatchTouchEvent', o.end === 'cancel' ? { type: 'touchCancel', touchPoints: [] } : { type: 'touchEnd', touchPoints: [] });
}

async function boxOf(l: Locator) {
  return (await l.boundingBox())!;
}

async function startSession(page: Page) {
  const client = await freshClient(admin, workspaceId, 'Dana', `Pull${unique()}`);
  created.clients.push(client);
  await signInAsCoach(page);
  const workoutId = await seedSectionedWorkout(admin, {
    workspaceId,
    clientId: client,
    name: `Upper A ${unique()}`,
    scheduledOn: await browserToday(page),
    sections: [],
    blocks: [{ exercises: ['Barbell Squat'] }, { exercises: ['Barbell Deadlift'] }],
  });
  created.workouts.push(workoutId);
  await page.goto(`/clients/${client}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  const tick = page.getByRole('button', { name: 'Done: Barbell Squat Set 1 of 2' });
  await tick.click();
  await expect(tick).toHaveAttribute('aria-pressed', 'true');
  return { client, workoutId };
}

const logs = async (workoutId: string) => {
  const rows = await admin.from('workout_logs').select('id, status').eq('workout_id', workoutId);
  if (rows.error) throw rows.error;
  return rows.data;
};

async function openFinish(page: Page) {
  await page.getByRole('button', { name: 'Finish session' }).click();
  const sheet = page.getByRole('dialog', { name: "3 sets aren't ticked" });
  await expect(sheet).toBeVisible();
  return sheet;
}

const transformOf = (l: Locator) => l.evaluate((el) => (el as HTMLElement).style.transform);

test.describe('Finish sheet', () => {
  test('pulling it down closes it; the session stays open and finishes once afterwards', async ({ page }) => {
    test.slow();
    const { client, workoutId } = await startSession(page);
    const cdp = await page.context().newCDPSession(page);
    const sheet = await openFinish(page);
    const b = await boxOf(sheet);
    await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 260 }, 500);
    await expect(sheet).toBeHidden();
    // Nothing finished, nothing lost: still on the logger, one log, in progress, the tick still there.
    await expect(page).toHaveURL(new RegExp(`/log/${workoutId}$`));
    expect(await logs(workoutId)).toEqual([expect.objectContaining({ status: 'in_progress' })]);
    await expect(page.getByRole('button', { name: 'Done: Barbell Squat Set 1 of 2' })).toHaveAttribute('aria-pressed', 'true');
    // Open it again and finish: saved once.
    const again = await openFinish(page);
    await again.getByRole('button', { name: 'Finish anyway (1 set)' }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${client}/logs/[0-9a-f-]{36}(\\?award=1)?$`));
    await expect.poll(async () => (await logs(workoutId)).map((l) => l.status)).toEqual(['completed']);
  });

  test('a pull starting on a button pulls it and does not press it', async ({ page }) => {
    test.slow();
    const { workoutId } = await startSession(page);
    const cdp = await page.context().newCDPSession(page);
    const sheet = await openFinish(page);
    const markAll = await boxOf(sheet.getByRole('button', { name: 'Mark all done and finish' }));
    await finger(cdp, { x: markAll.x + 60, y: markAll.y + 10 }, { x: markAll.x + 60, y: markAll.y + 300 }, 500);
    await expect(sheet).toBeHidden();
    expect(await logs(workoutId)).toEqual([expect.objectContaining({ status: 'in_progress' })]);
  });

  test('a short pull springs back and a quick flick closes', async ({ page }) => {
    test.slow();
    await startSession(page);
    const cdp = await page.context().newCDPSession(page);
    const sheet = await openFinish(page);
    const b = await boxOf(sheet);
    let midTransform = '';
    await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 50 }, 500, { hold: async () => { midTransform = await transformOf(sheet); } });
    expect(midTransform).toMatch(/translateY\(\d+(\.\d+)?px\)/);
    await expect(sheet).toBeVisible();
    await expect.poll(() => transformOf(sheet)).toBe('');
    expect(Math.round((await boxOf(sheet)).y)).toBe(Math.round(b.y));
    // A quick flick: short but fast.
    await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 70 }, 40, { steps: 4 });
    await expect(sheet).toBeHidden();
  });

  test('taps inside never close it, even on its empty edges; a cancelled touch springs back', async ({ page }) => {
    test.slow();
    await startSession(page);
    const cdp = await page.context().newCDPSession(page);
    const sheet = await openFinish(page);
    const b = await boxOf(sheet);
    await page.touchscreen.tap(b.x + 3, b.y + b.height - 3);
    await page.touchscreen.tap(b.x + 195, b.y + 12);
    await sheet.getByRole('heading').tap();
    await page.touchscreen.tap(b.x + 3, b.y + 90);
    await expect(sheet).toBeVisible();
    await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 260 }, 400, { end: 'cancel' });
    await expect(sheet).toBeVisible();
    await expect.poll(() => transformOf(sheet)).toBe('');
    // The dimmed page above it still means Keep logging.
    await page.touchscreen.tap(195, 20);
    await expect(sheet).toBeHidden();
  });

  test('it does not close while the session is being saved', async ({ page }) => {
    test.slow();
    const { workoutId } = await startSession(page);
    const cdp = await page.context().newCDPSession(page);
    const sheet = await openFinish(page);
    const b = await boxOf(sheet);
    // Hold the save: the finish request never answers until released.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route(/rest\/v1|\/api\//, async (route) => {
      if (route.request().method() !== 'GET') await held;
      await route.continue();
    });
    await sheet.getByRole('button', { name: 'Finish anyway (1 set)' }).click();
    await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 260 }, 400);
    await expect(sheet).toBeVisible();
    release();
    await expect.poll(async () => (await logs(workoutId)).map((l) => l.status), { timeout: 30_000 }).toEqual(['completed']);
  });

  test('Light and Dark pictures: at rest and half pulled', async ({ page }) => {
    test.skip(!SHOTS, 'only with SHEET_PULL_SHOTS=1');
    test.slow();
    mkdirSync(SHOTS!, { recursive: true });
    await startSession(page);
    const cdp = await page.context().newCDPSession(page);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      const sheet = await openFinish(page);
      const b = await boxOf(sheet);
      await sleep(400);
      await page.screenshot({ path: join(SHOTS!, `finish-rest-${theme}.png`) });
      await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 60 }, 400, {
        hold: async () => { await page.screenshot({ path: join(SHOTS!, `finish-half-${theme}.png`) }); },
        end: 'cancel',
      });
      await finger(cdp, { x: 195, y: b.y + 12 }, { x: 195, y: b.y + 260 }, 400);
      await expect(sheet).toBeHidden();
    }
  });
});

test.describe('Other sheets (the one pop-up)', () => {
  async function openAssign(page: Page) {
    const name = `Flick ${unique()}`;
    const id = await seedLibraryWorkout(admin, workspaceId, name);
    created.workouts.push(id);
    const last = `Flk${unique()}`;
    created.clients.push(await freshClient(admin, workspaceId, 'Ann', last));
    await signInAsCoach(page);
    await page.goto(`/workouts?q=${encodeURIComponent(name)}`);
    await page.getByRole('button', { name: `Assign ${name}`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: `Assign ${name}` });
    await expect(dialog).toBeVisible();
    return { dialog, last };
  }

  test('a quick flick closes a clean sheet; scrolling the sheet never does', async ({ page }) => {
    test.slow();
    const { dialog } = await openAssign(page);
    const cdp = await page.context().newCDPSession(page);
    const b = await boxOf(dialog);
    // Scrolling up and down inside the body: nothing closes.
    await finger(cdp, { x: 195, y: b.y + b.height / 2 }, { x: 195, y: b.y + b.height / 2 - 150 }, 300);
    await finger(cdp, { x: 195, y: b.y + b.height / 2 - 150 }, { x: 195, y: b.y + b.height / 2 + 20 }, 600);
    await expect(dialog).toBeVisible();
    await finger(cdp, { x: 195, y: b.y + 30 }, { x: 195, y: b.y + 120 }, 40, { steps: 4 });
    await expect(dialog).toBeHidden();
  });

  test('with unsaved changes a pull still asks first and the choice stays', async ({ page }) => {
    test.slow();
    const { dialog, last } = await openAssign(page);
    await dialog.getByLabel('Search clients').fill(last);
    const pick = dialog.getByRole('checkbox', { name: `Ann ${last}`, exact: true });
    await pick.check();
    const cdp = await page.context().newCDPSession(page);
    const b = await boxOf(dialog);
    await finger(cdp, { x: 195, y: b.y + 30 }, { x: 195, y: b.y + 300 }, 400);
    const ask = dialog.getByRole('group', { name: /Discard changes\?/ });
    await expect(ask).toBeVisible();
    await expect.poll(() => transformOf(dialog)).toBe('');
    await ask.getByRole('button', { name: 'Keep editing' }).click();
    await expect(pick).toBeChecked();
    await expect(dialog).toBeVisible();
  });
});
