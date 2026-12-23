import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';

// The coach's session logger when a save reaches the server but its reply is lost (a dropped connection): the page
// retries by itself, the server refuses the retry as stale because of our own earlier save, and the page must NOT say
// "This session changed somewhere else" (nobody else edited it), and the next edit must still save.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { workouts: string[]; users: string[] } = { workouts: [], users: [] };
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.workouts.length) {
    await admin.from('workout_logs').delete().in('workout_id', created.workouts);
    await admin.from('workouts').delete().in('id', created.workouts);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

/** The first server action to run after `armed()` reaches the server, then its reply is dropped; later ones pass. */
async function loseNextReply(page: Page, armed: () => boolean): Promise<{ lost: () => number; sent: () => number }> {
  let lost = 0;
  let sent = 0;
  await page.route('**/log/**', async (route) => {
    const req = route.request();
    if (!armed() || req.method() !== 'POST' || !req.headers()['next-action']) return route.continue();
    sent += 1; // every server action after arming: the lost save, then the page's own retry
    if (lost > 0) return route.continue();
    lost += 1;
    await route.fetch(); // the server gets it and saves
    return route.abort('connectionreset'); // the page never hears back
  });
  return { lost: () => lost, sent: () => sent };
}

test('a save whose reply is lost is retried without the "changed somewhere else" notice, and the next edit saves', async ({ page }) => {
  test.slow();
  const email = `lr-client-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: 'lr-password-123', email_confirm: true, user_metadata: { first_name: 'Maya', last_name: `Sample${unique()}` } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId: u.data.user.id, scheduledOn: today });
  created.workouts.push(workoutId);

  await signInAsCoach(page);
  await page.goto(`/clients/${u.data.user.id}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /Saved/i }).first()).toBeVisible();

  let armed = false;
  const drop = await loseNextReply(page, () => armed);
  const ticks = page.getByRole('button', { name: /^Done: / });
  armed = true;
  await ticks.nth(0).click();
  await expect.poll(() => drop.lost()).toBe(1);

  // The retry is refused as stale by our own save; no notice, and the page ends up saved.
  await expect(page.getByRole('status').filter({ hasText: /Saved/i }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/changed somewhere else/i)).toHaveCount(0);

  // A second save was really sent (the retry the server refused as stale), before the next edit.
  await expect.poll(() => drop.sent()).toBeGreaterThanOrEqual(2);
  const sentBefore = drop.sent();

  // A later edit is saved too (the page is not stuck on the old revision).
  await ticks.nth(1).click();
  await expect.poll(() => drop.sent()).toBeGreaterThan(sentBefore);
  const done = async () => {
    const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
    if (!l.data) return 0;
    const s = await admin.from('log_sets').select('id, completed_at, log_exercises!inner(log_id)').eq('log_exercises.log_id', l.data.id).not('completed_at', 'is', null);
    return s.data?.length ?? 0;
  };
  await expect.poll(done, { timeout: 30_000 }).toBe(2);
  await expect(page.getByText(/changed somewhere else/i)).toHaveCount(0);
});
