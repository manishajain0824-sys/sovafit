import { devices, expect, test, type CDPSession, type Locator } from '@playwright/test';
import { demoWorkspace, deleteCoach, newCoachWithClient, signInAs, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// Sheets with rows you drag to reorder (the reorder pop-up, Customize metrics): on a phone, by touch, dragging the top
// row down past the sheet's close distance moves the row and never pulls the sheet (see sheet-pull-close.spec.ts).

const admin = serviceClient();
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
test.use({ ...iphone13 });

type Pt = { x: number; y: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One finger down, moving in steps (virtual clock so speed does not depend on this machine), then up. */
async function drag(cdp: CDPSession, from: Pt, to: Pt, ms = 600, steps = 12) {
  const t0 = Date.now() / 1000;
  const at = (i: number) => t0 + (i * ms) / steps / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from], timestamp: at(0) });
  for (let i = 1; i <= steps; i++) {
    await sleep(30);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }], timestamp: at(i) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: at(steps) + 0.001 });
}
const center = async (l: Locator): Promise<Pt> => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const transformOf = (l: Locator) => l.evaluate((el) => (el as HTMLElement).style.transform);

test.describe('rows dragged to reorder', () => {
  test('Reorder pop-up: dragging the top row down 150 px moves the row, the sheet stays', async ({ page }) => {
    test.slow();
    const workspaceId = await demoWorkspace(admin);
    const w = await admin.from('workouts').insert({ workspace_id: workspaceId, name: `Reorder pull ${unique()}` }).select('id').single();
    if (w.error) throw w.error;
    try {
      for (const [position, name] of ['Barbell Squat', 'Barbell Deadlift', 'Dumbbell Walking Lunge'].entries()) {
        const blk = await admin.from('workout_blocks').insert({ workout_id: w.data.id, workspace_id: workspaceId, position, kind: 'straight' }).select('id').single();
        if (blk.error) throw blk.error;
        const ex = await admin.from('exercises').select('id').eq('name', name).is('workspace_id', null).limit(1).single();
        if (ex.error) throw ex.error;
        const we = await admin.from('workout_exercises').insert({ block_id: blk.data.id, workout_id: w.data.id, workspace_id: workspaceId, position: 0, exercise_id: ex.data.id }).select('id').single();
        if (we.error) throw we.error;
        const sets = await admin.from('workout_sets').insert([0, 1].map((p) => ({ workout_exercise_id: we.data.id, workout_id: w.data.id, workspace_id: workspaceId, position: p, target_reps_min: 8, target_reps_max: 8, target_weight_kg: 20, rest_seconds: 90 })));
        if (sets.error) throw sets.error;
      }
      await signInAsCoach(page);
      await page.goto(`/workouts/${w.data.id}`);
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: /^Reorder/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Reorder', exact: true });
      await expect(dialog).toBeVisible();
      await sleep(600);
      const rows = dialog.locator('li');
      const order = () => rows.evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace('⠿', '').trim().slice(0, 14)));
      const before = await order();
      expect(before).toHaveLength(3);
      const cdp = await page.context().newCDPSession(page);
      const handle = rows.first().locator('[aria-hidden="true"]').first();
      const from = await center(handle);
      await drag(cdp, from, { x: from.x, y: from.y + 150 });
      await expect(dialog).toBeVisible();
      expect(await transformOf(dialog)).toBe('');
      await expect(dialog.getByRole('group', { name: /Discard changes\?/ })).toHaveCount(0);
      await expect.poll(order).not.toEqual(before);
    } finally {
      await admin.from('workouts').delete().eq('id', w.data.id);
    }
  });

  test('Customize metrics: dragging the top metric down 150 px moves it, the sheet stays', async ({ page }) => {
    test.slow();
    const c = await newCoachWithClient(admin, 'PullRows');
    try {
      await signInAs(page, c.email);
      await page.goto(`/clients/${c.clientId}/metrics`);
      const sheet = page.getByRole('dialog', { name: 'Customize metrics' });
      await expect(async () => {
        if (!(await sheet.isVisible())) await page.getByRole('button', { name: 'Customize', exact: true }).click();
        await expect(sheet).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 15_000 });
      await sleep(600);
      const handles = sheet.getByRole('button', { name: /^Reorder / });
      const names = () => handles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      const before = await names();
      expect(before.length).toBeGreaterThan(2);
      const cdp = await page.context().newCDPSession(page);
      const from = await center(handles.first());
      await drag(cdp, from, { x: from.x, y: from.y + 150 });
      await expect(sheet).toBeVisible();
      expect(await transformOf(sheet)).toBe('');
      await expect(sheet.getByRole('group', { name: /Discard changes\?/ })).toHaveCount(0);
      await expect.poll(names).not.toEqual(before);
    } finally {
      await deleteCoach(admin, c);
    }
  });
});
