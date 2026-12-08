import { expect, test, type Page } from '@playwright/test';
import { deleteCoach, freshClient, newCoachWithClient, signInAs } from './assign-helpers';
import { serviceClient } from './helpers';

// The redesigned Home (lib/home-v2.ts): every coach since HOME_V2_EVERYONE. These tests use a coach of their own (not
// an internal account), so what a coach outside the team sees: and their layout changes (collapsed or hidden sections)
// never show up on the demo coach's Home in other tests running alongside. The layout is saved per coach in
// coach_home_prefs: each test starts from no saved layout and checks that what it changed is still there after a reload.
const admin = serviceClient();
let coach: Awaited<ReturnType<typeof newCoachWithClient>>;
let coachId: string;
let workspaceId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  coach = await newCoachWithClient(admin, 'HomeV2');
  coachId = coach.coachId;
  workspaceId = coach.workspaceId;
});
test.afterAll(async () => {
  if (coach) await deleteCoach(admin, coach);
});

const signInAsCoach = (page: Page) => signInAs(page, coach.email);

const clearLayout = async () => {
  const r = await admin.from('coach_home_prefs').delete().eq('coach_id', coachId).eq('workspace_id', workspaceId);
  if (r.error) throw r.error;
};
test.beforeEach(clearLayout);

/** The sections on screen, in order. */
const sections = (page: Page) => page.locator('[data-home-section]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.homeSection));
const saved = (page: Page) => page.waitForResponse((r) => r.url().includes('/rpc/save_coach_home_prefs') && r.ok());

async function openHome(page: Page) {
  await page.goto('/home');
  await expect(page.locator('[data-home-v2]')).toBeVisible();
}

test('a coach outside the internal list gets the redesigned Home at once, never today\'s Home first', async ({ page }) => {
  // The internal-accounts answer never arrives: Home must not wait for it, nor show today's Home meanwhile.
  await page.route('**/rest/v1/rpc/analytics_internal', () => {});
  await signInAsCoach(page);
  await page.addInitScript(() => {
    // Records whether today's Home (its "This week:" line or Today list) was ever on screen while Home loaded.
    const seen = () => Boolean(document.querySelector('#today') || /This week:/.test(document.body?.innerText ?? ''));
    new MutationObserver(() => {
      if (seen()) (window as unknown as { oldHome?: boolean }).oldHome = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/home');
  await expect(page.locator('[data-home-v2]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { oldHome?: boolean }).oldHome ?? false)).toBe(false);
});

test('View all in Needs attention moves keyboard focus to the first row it reveals', async ({ page }) => {
  // Five clients with nothing planned, so Needs attention has more than its first 4 rows.
  const ids: string[] = [];
  const tag = `${Date.now()}`.slice(-7);
  try {
    for (let i = 0; i < 5; i++) ids.push(await freshClient(admin, workspaceId, 'Focus', `Aview${tag}${i}`));
    await signInAsCoach(page);
    await openHome(page);
    const region = page.locator('[data-home-section="attention"]');
    const viewAll = region.getByRole('button', { name: /^View all \d+$/ });
    await viewAll.focus();
    await page.keyboard.press('Enter');
    await expect(viewAll).toHaveCount(0);
    const fifth = region.getByRole('list', { name: 'Clients who need attention' }).locator('li').nth(4).getByRole('link').first();
    await expect(fifth).toBeFocused();
  } finally {
    for (const id of ids) await admin.auth.admin.deleteUser(id);
  }
});

test('the default layout, then reorder (keyboard) and hide in Edit Home, kept after a reload', async ({ page }) => {
  await signInAsCoach(page);
  await openHome(page);
  await expect(page.getByRole('heading', { level: 1, name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  await expect.poll(() => sections(page)).toEqual(['search', 'quick', 'assess', 'overview', 'upcoming', 'attention', 'activity', 'pinned']);
  // The weekly summary line is gone; its numbers live in Client overview.
  await expect(page.getByText(/^This week:/)).toHaveCount(0);
  await expect(page.locator('[data-overview-tile]')).toHaveCount(4);
  // Tap a tile: what its number is made of, for the period.
  await page.locator('[data-overview-tile="adherence"]').click();
  const detail = page.getByRole('dialog', { name: 'Workout adherence' });
  await expect(detail.getByTestId('overview-detail-adherence')).toBeVisible();
  await expect(detail.getByText('Loading…')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit Home' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit Home' })).toBeVisible();
  const handle = page.getByRole('button', { name: 'Move Pinned forms' });
  await handle.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(page.locator('[data-edit-row]').nth(5)).toHaveAttribute('data-edit-row', 'pinned');
  await page.getByRole('switch', { name: 'Show Recent activity' }).uncheck();
  await expect(page.getByRole('switch', { name: 'Show Search' })).toHaveCount(0);
  const done = saved(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await done;

  const expected = ['search', 'quick', 'assess', 'overview', 'upcoming', 'pinned', 'attention'];
  await expect.poll(() => sections(page)).toEqual(expected);
  await page.reload();
  await expect(page.locator('[data-home-v2]')).toBeVisible();
  await expect.poll(() => sections(page)).toEqual(expected);
  const row = await admin.from('coach_home_prefs').select('section_order, hidden').eq('coach_id', coachId).eq('workspace_id', workspaceId).single();
  expect(row.data?.hidden).toEqual(['activity']);
});

test('drag a section by its handle, with a drop line while dragging', async ({ page }) => {
  await signInAsCoach(page);
  await openHome(page);
  await page.getByRole('button', { name: 'Edit Home' }).click();
  const from = await page.getByRole('button', { name: 'Move Quick actions' }).boundingBox();
  const to = await page.locator('[data-edit-row="overview"]').boundingBox();
  if (!from || !to) throw new Error('rows not laid out');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + to.height - 4, { steps: 8 });
  await expect(page.locator('[data-drop]')).toHaveCount(1);
  await page.mouse.up();
  await expect.poll(() => page.locator('[data-edit-row]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.editRow))).toEqual(
    ['search', 'assess', 'overview', 'quick', 'upcoming', 'attention', 'activity', 'pinned'],
  );
  const done = saved(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await done;
  await page.reload();
  await expect.poll(() => sections(page)).toEqual(['search', 'assess', 'overview', 'quick', 'upcoming', 'attention', 'activity', 'pinned']);
});

test('collapse a section and change the overview period (30 days, then a custom range), kept after a reload; Reset to default', async ({ page }) => {
  await signInAsCoach(page);
  await openHome(page);
  const upcoming = page.locator('[data-home-section="upcoming"]');
  await expect(upcoming.getByRole('link', { name: /View schedule/ })).toBeVisible();
  let save = saved(page);
  await page.getByRole('button', { name: 'Collapse Upcoming workouts' }).click();
  await save;
  await expect(upcoming.getByRole('link', { name: /View schedule/ })).toHaveCount(0);

  save = saved(page);
  await page.getByRole('button', { name: 'Period: Last 7 days' }).click();
  await page.getByRole('button', { name: 'Last 30 days', exact: true }).click();
  await save;
  await expect(page.getByRole('button', { name: 'Period: Last 30 days' })).toBeVisible();

  await page.reload();
  await expect(page.locator('[data-home-v2]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show Upcoming workouts' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Period: Last 30 days' })).toBeVisible();
  await expect(page.locator('[data-overview-tile="forms"]')).toContainText('Sent in these 30 days');

  // A custom range longer than a year can't be applied.
  await page.getByRole('button', { name: 'Period: Last 30 days' }).click();
  await page.getByRole('button', { name: 'Custom range' }).click();
  const periodBox = page.getByRole('dialog', { name: 'Period' });
  await periodBox.getByLabel('From', { exact: true }).fill('2024-01-01');
  await periodBox.getByLabel('To', { exact: true }).fill('2025-06-01');
  await expect(page.getByText('Pick a range of a year or less.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeDisabled();

  // A custom range within a year is saved with its dates and is still there after a reload.
  await periodBox.getByLabel('From', { exact: true }).fill('2026-11-01');
  await periodBox.getByLabel('To', { exact: true }).fill('2026-11-30');
  save = saved(page);
  await page.getByRole('button', { name: 'Apply' }).click();
  await save;
  const row = await admin.from('coach_home_prefs').select('period, period_from, period_to').eq('coach_id', coachId).eq('workspace_id', workspaceId).single();
  expect(row.data).toEqual({ period: 'custom', period_from: '2026-11-01', period_to: '2026-11-30' });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Period: 1 Nov – 30 Nov' })).toBeVisible();

  // Reset to default brings every section back, open, in the default order (the period stays).
  await page.getByRole('button', { name: 'Edit Home' }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  save = saved(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await save;
  await expect.poll(() => sections(page)).toEqual(['search', 'quick', 'assess', 'overview', 'upcoming', 'attention', 'activity', 'pinned']);
  await expect(page.getByRole('button', { name: 'Collapse Upcoming workouts' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Period: 1 Nov – 30 Nov' })).toBeVisible();
});

test('Quick actions and Run an assessment have no collapse control and open even if an older layout saved them collapsed; Pinned forms keeps its own', async ({ page }) => {
  // A layout saved before 4 Dec 2026, when both could be collapsed.
  const seeded = await admin
    .from('coach_home_prefs')
    .insert({ coach_id: coachId, workspace_id: workspaceId, section_order: [], hidden: [], collapsed: ['quick', 'assess'], period: '7d' });
  if (seeded.error) throw seeded.error;
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  await openHome(page);

  for (const name of ['Quick actions', 'Run an assessment']) {
    await expect(page.getByRole('button', { name: `Collapse ${name}` })).toHaveCount(0);
    await expect(page.getByRole('button', { name: `Show ${name}` })).toHaveCount(0);
  }
  await expect(page.locator('[data-home-section="quick"]')).not.toHaveAttribute('data-collapsed', '');
  await expect(page.locator('[data-home-section="assess"]')).not.toHaveAttribute('data-collapsed', '');
  await expect(page.getByTestId('run-hero-input')).toBeVisible();
  await expect(page.getByTestId('run-hero')).toContainText('Movement · Imbalances · Exercise recommendations');

  // The two quick actions share the whole row equally.
  const quick = page.locator('[data-home-section="quick"]');
  const row = await quick.boundingBox();
  const add = await quick.getByRole('link', { name: 'Add client' }).boundingBox();
  const workout = await quick.getByRole('link', { name: 'New workout' }).boundingBox();
  if (!row || !add || !workout) throw new Error('quick actions not laid out');
  expect(Math.abs(add.width - workout.width)).toBeLessThan(1);
  expect(workout.x + workout.width).toBeGreaterThan(row.x + row.width - 1);

  // Start is the filled copper button: pressing it with no name puts the cursor in the box. The hint is its description.
  await page.getByTestId('run-hero-start').click();
  await expect(page.getByTestId('run-hero-input')).toBeFocused();
  await expect(page.getByTestId('run-hero-input')).toHaveAccessibleDescription(/Pick a client, or type a name for someone not in the app yet/);

  // Pinned forms keeps its chevron.
  await expect(page.locator('[data-home-section="pinned"]').getByRole('button', { name: 'Collapse Pinned forms' })).toHaveAttribute('aria-expanded', 'true');
});
