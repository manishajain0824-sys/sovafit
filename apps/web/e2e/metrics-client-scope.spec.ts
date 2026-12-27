import { expect, test, type Locator, type Page } from '@playwright/test';
import { deleteCoach, freshClient, newCoachWithClient, signInAs } from './assign-helpers';
import { APPLE_HEALTH_ONLY_KEYS } from '@caltracker/shared';
import { serviceClient, settle } from './helpers';

// Metrics for one client or for all (spec 2026-12-02-client-metrics): the coach adds a metric for this client only
// (with a "<Name> only" chip) or for every client, shows a one-client metric for all clients later, sees the ones a
// client made ("Added by Maya"), and edits or deletes every value of the client (an Apple Health value: Delete
// only). Each test makes its own coach (in kg) with two clients, Maya and Leo.
const admin = serviceClient();
const MS_DAY = 86_400_000;
const isoDay = (n: number) => new Intl.DateTimeFormat('en-CA').format(new Date(Date.now() - n * MS_DAY));

type Setup = Awaited<ReturnType<typeof newCoachWithClient>> & { maya: string; leo: string };

async function setup(): Promise<Setup> {
  const c = await newCoachWithClient(admin, 'Scope');
  const u = await admin.from('profiles').update({ units: 'kg' }).eq('id', c.coachId);
  if (u.error) throw u.error;
  const maya = await freshClient(admin, c.workspaceId, 'Maya', 'Reyes');
  const leo = await freshClient(admin, c.workspaceId, 'Leo', 'Park');
  return { ...c, maya, leo };
}

async function teardown(s: Setup) {
  await deleteCoach(admin, s);
  await admin.auth.admin.deleteUser(s.maya);
  await admin.auth.admin.deleteUser(s.leo);
}

async function seedMetric(s: Setup, o: { name: string; clientId: string | null; by?: 'coach' | 'client' }): Promise<string> {
  const r = await admin
    .from('custom_metrics')
    .insert({ workspace_id: s.workspaceId, client_id: o.clientId, name: o.name, kind: 'length', unit_label: 'cm', min: 10, max: 200, decimals: 1, created_by_role: o.by ?? 'coach' })
    .select('id')
    .single();
  if (r.error) throw r.error;
  return r.data.id;
}

async function seedValue(s: Setup, o: { clientId: string; key: string; value: number; ago: number; by: 'coach' | 'client'; source?: 'manual' | 'apple_health' }) {
  const source = o.source ?? 'manual';
  const r = await admin.from('body_metrics').insert({
    workspace_id: s.workspaceId,
    client_id: o.clientId,
    metric_key: o.key,
    value: o.value,
    measured_on: isoDay(o.ago),
    source,
    entered_by_role: o.by,
    external_id: source === 'apple_health' ? `hk-${Math.random()}` : null,
  });
  if (r.error) throw r.error;
}

const cards = (page: Page) => page.getByRole('list', { name: 'Body metrics' });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize metrics' });
const settled = async (page: Page) => {
  await expect(page.getByTestId('customize-metrics-body')).toHaveAttribute('data-pending', '0');
  await expect(page.getByTestId('customize-metrics-body')).toHaveAttribute('data-locked', 'false');
};
const group = (page: Page, name: string) => sheet(page).getByRole('list', { name, exact: true });

/**
 * Right after a load the server-rendered button can be clicked before React has hydrated it, and that click is lost:
 * click again until the dialog is open (only while it is not, so a late first click is not undone).
 */
async function clickOpens(button: Locator, dialog: Locator) {
  await expect(async () => {
    if (!(await dialog.isVisible())) await button.click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

async function openCustomize(page: Page, clientId: string) {
  await page.goto(`/clients/${clientId}/metrics`);
  await clickOpens(page.getByRole('button', { name: 'Customize', exact: true }), sheet(page));
}

/** Fills the new-metric form (a length, 10 to 80 cm) and picks who it's for. */
async function addMetric(page: Page, name: string, scope?: 'This client only' | 'All clients') {
  await sheet(page).getByRole('button', { name: '+ New metric' }).click();
  const form = sheet(page).getByRole('form', { name: 'New metric' });
  await form.getByLabel('Metric name').fill(name);
  if (scope) await form.getByRole('button', { name: scope, exact: true }).click();
  await form.getByLabel('Measured as').selectOption('length');
  await form.getByLabel('Smallest value (cm)').fill('10');
  await form.getByLabel('Largest value (cm)').fill('80');
  await sheet(page).getByRole('button', { name: 'Add metric' }).click();
}

const SIZES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: 'desktop', viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
] as const;

for (const size of SIZES) {
  test.describe(`at ${size.name}`, () => {
    test.use({ viewport: size.viewport, isMobile: size.isMobile, hasTouch: size.hasTouch });

    test('a this-client-only metric shows for Maya only, with the "<Name> only" chip', async ({ page }) => {
      // A long journey: about 28 s of real steps on a loaded CI shard (trace: no step hangs), so the 30 s default is too tight. Slow = 90 s; a real hang still fails.
      test.slow();
      const s = await setup();
      try {
        await signInAs(page, s.email);
        await openCustomize(page, s.maya);
        await sheet(page).getByRole('switch', { name: 'Custom layout for Maya' }).click();
        await settled(page);

        // The form starts on "This client only", with its helper line; All clients changes the line.
        await sheet(page).getByRole('button', { name: '+ New metric' }).click();
        const form = sheet(page).getByRole('form', { name: 'New metric' });
        await expect(form.getByRole('button', { name: 'This client only', exact: true })).toHaveAttribute('aria-pressed', 'true');
        // Measured as starts on Length; Add metric (pinned in the footer) waits for a name.
        await expect(form.getByLabel('Measured as')).toHaveValue('length');
        await expect(sheet(page).getByRole('button', { name: 'Add metric' })).toHaveAttribute('aria-disabled', 'true');
        await expect(sheet(page).getByRole('button', { name: 'Add metric' })).toBeInViewport({ ratio: 1 });
        await expect(form.getByText('Only on Maya’s Metrics. You can show it for all clients later.')).toBeVisible();
        await form.getByRole('button', { name: 'All clients', exact: true }).click();
        await expect(form.getByText('On every client’s Metrics, now and later.')).toBeVisible();
        await form.getByRole('button', { name: 'This client only', exact: true }).click();
        await form.getByLabel('Metric name').fill('Biceps');
        await form.getByLabel('Measured as').selectOption('length');
        await form.getByLabel('Smallest value (cm)').fill('10');
        await form.getByLabel('Largest value (cm)').fill('80');
        await sheet(page).getByRole('button', { name: 'Add metric' }).click();
        await expect(sheet(page).getByText('Biceps added for Maya only.')).toBeVisible();
        await expect(group(page, 'Only for Maya').getByRole('switch', { name: 'Biceps' })).toHaveAttribute('aria-checked', 'true');
        await expect(group(page, 'Metrics for every client').getByRole('switch', { name: 'Biceps' })).toHaveCount(0);
        await settled(page);
        const saved = await admin.from('custom_metrics').select('client_id, created_by_role').eq('workspace_id', s.workspaceId).single();
        expect(saved.data).toEqual({ client_id: s.maya, created_by_role: 'coach' });
        await page.goBack();
        await expect(sheet(page)).toBeHidden();

        await page.getByRole('button', { name: '+ Log metric' }).click();
        const dialog = page.getByRole('dialog', { name: 'Log a metric' });
        await dialog.getByRole('button', { name: 'Biceps', exact: true }).click();
        await dialog.getByLabel('Biceps').fill('13.4');
        await dialog.getByRole('button', { name: 'Save biceps' }).click();
        await expect(dialog).toBeHidden();
        await expect(cards(page).getByRole('link', { name: /^Biceps\s+Maya only\s+13\.4\s*cm/ })).toBeVisible();

        // Leo: no Biceps tile, no Biceps row.
        await openCustomize(page, s.leo);
        await expect(cards(page).locator('[data-metric^="custom:"]')).toHaveCount(0);
        await expect(sheet(page).getByRole('switch', { name: 'Biceps' })).toHaveCount(0);
      } finally {
        await teardown(s);
      }
    });
  });
}

test('All clients: the metric shows on every client, including an existing per-client layout', async ({ page }) => {
  // Four page loads and three saves: 19 s of the 30 s limit on a quiet machine (26 Dec).
  test.slow();
  const s = await setup();
  try {
    // Leo already has a layout of his own.
    const own = await admin.from('metric_layouts').insert({ workspace_id: s.workspaceId, client_id: s.leo, tile_order: ['waist_cm', 'weight_kg'], hidden: [] });
    if (own.error) throw own.error;
    await signInAs(page, s.email);
    await openCustomize(page, s.maya);
    // Editing the layout for every client (Maya's custom layout off): the form still starts on This client only.
    await expect(sheet(page).getByRole('switch', { name: 'Custom layout for Maya' })).toHaveAttribute('aria-checked', 'false');
    await sheet(page).getByRole('button', { name: '+ New metric' }).click();
    await expect(sheet(page).getByRole('form', { name: 'New metric' }).getByRole('button', { name: 'This client only', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sheet(page).getByRole('button', { name: 'Cancel' }).click();
    await addMetric(page, 'Hips', 'All clients');
    await expect(sheet(page).getByText('Hips added.')).toBeVisible();
    await expect(group(page, 'Metrics for every client').getByRole('switch', { name: 'Hips' })).toHaveAttribute('aria-checked', 'true');
    await settled(page);
    const saved = await admin.from('custom_metrics').select('id, client_id').eq('workspace_id', s.workspaceId).single();
    expect(saved.data?.client_id).toBeNull();
    const key = `custom:${saved.data?.id}`;

    // A later change to the default keeps Hips shown (the sheet knows the add put it on the layouts).
    await sheet(page).getByRole('switch', { name: 'VO2 max' }).click();
    await settled(page);
    await page.goBack();
    await expect(cards(page).locator(`[data-metric="${key}"]`)).toBeVisible();
    await expect(cards(page).getByRole('link', { name: /^Hips\s/ })).toHaveCount(0);

    for (const id of [s.leo, s.clientId]) {
      await page.goto(`/clients/${id}/metrics`);
      await expect(cards(page).locator(`[data-metric="${key}"]`)).toBeVisible();
      // No chip on an all-client metric.
      await expect(cards(page).locator(`[data-metric="${key}"]`)).toHaveText(/^Hips\s*Not logged yet/);
    }
  } finally {
    await teardown(s);
  }
});

test('Show for all clients… moves Biceps to "Metrics for every client" after the confirm', async ({ page }) => {
  const s = await setup();
  try {
    const id = await seedMetric(s, { name: 'Biceps', clientId: s.maya });
    const own = await admin.from('metric_layouts').insert({ workspace_id: s.workspaceId, client_id: s.maya, tile_order: ['weight_kg'], hidden: [] });
    if (own.error) throw own.error;
    await signInAs(page, s.email);
    await openCustomize(page, s.maya);
    await expect(sheet(page).getByRole('switch', { name: 'Custom layout for Maya' })).toHaveAttribute('aria-checked', 'true');
    await expect(group(page, 'Only for Maya').getByRole('switch', { name: 'Biceps' })).toBeVisible();

    await sheet(page).getByRole('button', { name: 'More for Biceps' }).click();
    await page.getByRole('menuitem', { name: 'Show for all clients…' }).click();
    const confirm = sheet(page).getByRole('alertdialog', { name: 'Show Biceps for all clients?' });
    // It says it can't be undone (ui-rules §10.2).
    await expect(confirm).toContainText('It joins every client’s Metrics tab, for current and new clients. It can’t go back to Maya only.');
    // Cancel leaves it as it was.
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await sheet(page).getByRole('button', { name: 'More for Biceps' }).click();
    await page.getByRole('menuitem', { name: 'Show for all clients…' }).click();
    await sheet(page).getByRole('alertdialog', { name: 'Show Biceps for all clients?' }).getByRole('button', { name: 'Show for all clients', exact: true }).click();
    await expect(sheet(page).getByText('Biceps shows for all clients.')).toBeVisible();
    await expect(group(page, 'Metrics for every client').getByRole('switch', { name: 'Biceps' })).toHaveAttribute('aria-checked', 'true');
    await expect(group(page, 'Only for Maya')).toHaveCount(0);
    await settled(page);
    // The ⋯ menu no longer offers it.
    await sheet(page).getByRole('button', { name: 'More for Biceps' }).click();
    await expect(page.getByRole('menuitem', { name: 'Show for all clients…' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const row = await admin.from('custom_metrics').select('client_id').eq('id', id).single();
    expect(row.data?.client_id).toBeNull();
    await page.goto(`/clients/${s.leo}/metrics`);
    await expect(cards(page).locator(`[data-metric="custom:${id}"]`)).toHaveText(/^Biceps\s*Not logged yet/);
  } finally {
    await teardown(s);
  }
});

test('a client-made metric shows "Added by Maya", can be renamed and removed, but has no Show for all clients', async ({ page }) => {
  const s = await setup();
  try {
    const id = await seedMetric(s, { name: 'Calf', clientId: s.maya, by: 'client' });
    await seedValue(s, { clientId: s.maya, key: `custom:${id}`, value: 38.2, ago: 0, by: 'client' });
    await signInAs(page, s.email);
    await page.goto(`/clients/${s.maya}/metrics`);
    await expect(cards(page).getByRole('link', { name: /^Calf\s+Added by Maya\s+38\.2\s*cm\s+Today · logged by Maya$/ })).toBeVisible();

    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    // Editing the default: listed under Only for Maya with ⋯ only (no switch, no moves), never in the default layout.
    const row = group(page, 'Only for Maya').getByRole('listitem').filter({ hasText: 'Calf' });
    await expect(row).toContainText('added by Maya');
    await expect(sheet(page).getByText('To hide or reorder, turn on Custom layout for Maya.')).toBeVisible();
    await expect(sheet(page).getByRole('switch', { name: 'Calf' })).toHaveCount(0);
    await expect(sheet(page).getByRole('button', { name: 'Reorder Calf' })).toHaveCount(0);
    await sheet(page).getByRole('button', { name: 'More for Calf' }).click();
    await expect(page.getByRole('menuitem', { name: 'Show for all clients…' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Rename…' }).click();
    const rename = sheet(page).getByRole('form', { name: 'Rename Calf' });
    await rename.getByLabel('Metric name').fill('Left calf');
    await rename.getByRole('button', { name: 'Save name' }).click();
    await expect(sheet(page).getByText('Renamed to Left calf.')).toBeVisible();
    await settled(page);

    await sheet(page).getByRole('button', { name: 'More for Left calf' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    const confirm = sheet(page).getByRole('alertdialog', { name: 'Delete Left calf?' });
    await expect(confirm).toContainText('Its tile disappears from Maya’s Metrics tab');
    await confirm.getByRole('button', { name: 'Delete metric' }).click();
    await expect(sheet(page).getByText('Left calf deleted. Its history is kept.')).toBeVisible();
    await settled(page);
    const after = await admin.from('custom_metrics').select('name, archived_at').eq('id', id).single();
    expect(after.data?.name).toBe('Left calf');
    expect(after.data?.archived_at).not.toBeNull();
  } finally {
    await teardown(s);
  }
});

test('editing the default: a this-client-only add shows under Only for Maya with ⋯ only; Show for all moves it up, and the default never lists it before', async ({ page }) => {
  const s = await setup();
  try {
    await signInAs(page, s.email);
    await openCustomize(page, s.maya);
    await expect(sheet(page).getByRole('switch', { name: 'Custom layout for Maya' })).toHaveAttribute('aria-checked', 'false');
    await addMetric(page, 'Biceps', 'This client only');
    await expect(sheet(page).getByText('Biceps added for Maya only.')).toBeVisible();
    await expect(group(page, 'Only for Maya').getByText('Biceps', { exact: true })).toBeVisible();
    await expect(sheet(page).getByRole('switch', { name: 'Biceps' })).toHaveCount(0);
    await sheet(page).getByRole('button', { name: 'More for Biceps' }).click();
    await expect(page.getByRole('menuitem', { name: 'Move up' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Rename…' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Show for all clients…' }).click();
    await sheet(page).getByRole('alertdialog', { name: 'Show Biceps for all clients?' }).getByRole('button', { name: 'Show for all clients', exact: true }).click();
    await expect(sheet(page).getByText('Biceps shows for all clients.')).toBeVisible();
    await expect(group(page, 'Metrics for every client').getByRole('switch', { name: 'Biceps' })).toHaveAttribute('aria-checked', 'true');
    await expect(group(page, 'Only for Maya')).toHaveCount(0);
    await settled(page);
    // A later change to the default keeps Biceps (the sheet knows Show for all put it there).
    await sheet(page).getByRole('switch', { name: 'Waist' }).click();
    await settled(page);
    const saved = await admin.from('metric_layouts').select('tile_order, hidden').eq('workspace_id', s.workspaceId).is('client_id', null).single();
    const id = (await admin.from('custom_metrics').select('id').eq('workspace_id', s.workspaceId).single()).data?.id;
    expect(saved.data?.tile_order).toContain(`custom:${id}`);
    // The Apple Health readings are listed but stay off until the coach switches them on.
    expect(saved.data?.hidden).toEqual(['waist_cm', ...APPLE_HEALTH_ONLY_KEYS]);
  } finally {
    await teardown(s);
  }
});

test('the coach edits and deletes a client-entered value; an Apple Health value has Delete but no Edit', async ({ page }) => {
  const s = await setup();
  try {
    await seedValue(s, { clientId: s.maya, key: 'weight_kg', value: 71, ago: 1, by: 'client' });
    await seedValue(s, { clientId: s.maya, key: 'weight_kg', value: 72, ago: 5, by: 'client', source: 'apple_health' });
    await signInAs(page, s.email);
    await page.goto(`/clients/${s.maya}/metrics/body/weight_kg`);
    const entries = page.getByTestId('metric-entries');
    await expect(entries.getByRole('listitem')).toHaveCount(2);

    // Apple Health: Delete only.
    await entries.getByRole('button', { name: /^More for 72\.0 kg/ }).click();
    await expect(page.getByRole('menuitem', { name: 'Edit entry' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Delete entry…' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Maya's typed value: Edit, then Delete.
    await entries.getByRole('button', { name: /^More for 71\.0 kg/ }).click();
    await page.getByRole('menuitem', { name: 'Edit entry' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit weight' });
    await dialog.getByLabel('Weight').fill('70.4');
    await dialog.getByRole('button', { name: 'Save weight' }).click();
    await expect(dialog).toBeHidden();
    await expect(entries.getByText('70.4 kg', { exact: true })).toBeVisible();
    const edited = await admin.from('body_metrics').select('value, entered_by_role').eq('client_id', s.maya).eq('source', 'manual').single();
    expect({ value: Number(edited.data?.value), by: edited.data?.entered_by_role }).toEqual({ value: 70.4, by: 'client' });

    await entries.getByRole('button', { name: /^More for 72\.0 kg/ }).click();
    await page.getByRole('menuitem', { name: 'Delete entry…' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Delete this weight entry?' });
    await confirm.getByRole('button', { name: 'Delete entry' }).click();
    await expect(confirm).toBeHidden();
    await expect(entries.getByRole('listitem')).toHaveCount(1);
    const left = await admin.from('body_metrics').select('source').eq('client_id', s.maya);
    expect(left.data).toEqual([{ source: 'manual' }]);
  } finally {
    await teardown(s);
  }
});

test('the scan form lists only InBody fields; custom metrics stay scoped where they still appear', async ({ page }) => {
  // A long journey: about 28 s of real steps on a loaded CI shard (trace: no step hangs), so the 30 s default is too tight. Slow = 90 s; a real hang still fails.
  test.slow();
  const s = await setup();
  try {
    await seedMetric(s, { name: 'Neck', clientId: null });
    const biceps = await seedMetric(s, { name: 'Biceps', clientId: s.maya });
    await seedMetric(s, { name: 'Thigh', clientId: s.leo });
    // An older scan of Maya's that holds a Biceps value (custom values stay on old scans).
    const scan = await admin
      .from('body_measurements')
      .insert({ workspace_id: s.workspaceId, client_id: s.maya, measured_on: new Intl.DateTimeFormat('en-CA').format(new Date(Date.now() - 3 * 86_400_000)), source: 'coach' })
      .select('id')
      .single();
    if (scan.error) throw scan.error;
    const vals = await admin.from('body_measurement_values').insert([
      { measurement_id: scan.data.id, metric_key: 'body_fat_pct', value: 22 },
      { measurement_id: scan.data.id, metric_key: `custom:${biceps}`, value: 31.5 },
    ]);
    if (vals.error) throw vals.error;
    await signInAs(page, s.email);
    for (const [id, first, mine, other] of [
      [s.maya, 'Maya', 'Biceps', 'Thigh'],
      [s.leo, 'Leo', 'Thigh', 'Biceps'],
    ] as const) {
      // Add a scan: the InBody sheet fields only, no custom metric of any scope.
      await page.goto(`/clients/${id}/metrics`);
      const form = page.getByRole('dialog', { name: 'Add a scan' });
      await clickOpens(page.getByRole('button', { name: 'Add scan' }), form);
      await expect(form.getByLabel('Body fat (%)', { exact: true })).toBeVisible();
      for (const name of ['Neck', 'Biceps', 'Thigh']) await expect(form.getByLabel(new RegExp(`^${name} \\(`))).toHaveCount(0);
      await form.getByRole('button', { name: 'Cancel' }).click();
      // Client scoping where custom metrics live (Customize): this client's and all-client ones, never another's.
      await openCustomize(page, id);
      await expect(group(page, 'Metrics for every client').getByRole('switch', { name: 'Neck' })).toHaveCount(1);
      await expect(group(page, `Only for ${first}`).getByText(mine, { exact: true })).toBeVisible();
      await expect(sheet(page).getByText(other, { exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeHidden();
    }
    // Editing Maya's older scan still shows (and keeps) its Biceps value.
    await page.goto(`/clients/${s.maya}/metrics`);
    const edit = page.getByRole('dialog', { name: 'Edit scan' });
    await clickOpens(page.getByRole('button', { name: /^Edit scan of/ }).first(), edit);
    await expect(edit.getByLabel(/^Biceps \(/)).toHaveValue('31.5');
    await expect(edit.getByLabel(/^Thigh \(/)).toHaveCount(0);
    await edit.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    await teardown(s);
  }
});

test('Required metrics: switches save for Maya only; Use for all clients copies them to Leo; a client-made metric is not listed', async ({ page }) => {
  const s = await setup();
  try {
    await seedMetric(s, { name: 'Calf', clientId: s.maya, by: 'client' });
    await signInAs(page, s.email);
    await page.goto(`/clients/${s.maya}/metrics`);
    await page.getByTestId('required-metrics-open').click();
    const dialog = page.getByRole('dialog', { name: 'Required metrics' });
    await expect(dialog).toBeVisible();
    // The six built-in metrics, never the one Maya made (she can delete it).
    await expect(dialog.getByTestId('required-metric-row')).toHaveCount(6);
    await expect(dialog.getByText('Maya added 1 metric in the app.', { exact: false })).toBeVisible();

    await dialog.getByRole('switch', { name: 'Required: Weight' }).click();
    await expect(dialog.getByTestId('required-metrics-status')).toHaveText('Weight required.');
    await expect
      .poll(async () => (await admin.from('client_metric_prefs').select('required').eq('client_id', s.maya).maybeSingle()).data?.required)
      .toEqual(['weight_kg']);
    // Leo is untouched until "Use for all clients".
    expect((await admin.from('client_metric_prefs').select('required').eq('client_id', s.leo).maybeSingle()).data).toBeNull();

    await dialog.getByRole('button', { name: 'Use for all clients…' }).click();
    await expect(dialog.getByText('This replaces what is required for each client now.', { exact: false })).toBeVisible();
    await dialog.getByRole('button', { name: 'Use for all clients', exact: true }).click();
    await expect(dialog.getByTestId('required-metrics-status')).toHaveText('Required metrics set for 3 clients.');
    const leo = await admin.from('client_metric_prefs').select('required').eq('client_id', s.leo).maybeSingle();
    expect(leo.data?.required).toEqual(['weight_kg']);

    // After a reload the sheet opens again (?sheet=required-metrics) and the switch is still on.
    // The action's refresh is still being applied when the notice shows; a reload now can be aborted by it.
    await settle(page);
    await page.reload();
    await expect(page.getByRole('dialog', { name: 'Required metrics' }).getByRole('switch', { name: 'Required: Weight' })).toHaveAttribute('aria-checked', 'true');
  } finally {
    await teardown(s);
  }
});

test('editing a scan keeps a value on a client-made metric (the field shows only on that scan)', async ({ page }) => {
  const s = await setup();
  try {
    const calf = await seedMetric(s, { name: 'Calf', clientId: s.maya, by: 'client' });
    const scan = await admin.from('body_measurements').insert({ workspace_id: s.workspaceId, client_id: s.maya, measured_on: isoDay(3), source: 'coach' }).select('id').single();
    if (scan.error) throw scan.error;
    const v = await admin.from('body_measurement_values').insert([
      { measurement_id: scan.data.id, metric_key: 'body_fat_pct', value: 22 },
      { measurement_id: scan.data.id, metric_key: `custom:${calf}`, value: 38.2 },
    ]);
    if (v.error) throw v.error;
    await signInAs(page, s.email);
    await page.goto(`/clients/${s.maya}/metrics`);
    await page.getByRole('button', { name: /^Edit scan of/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Edit scan' });
    await expect(dialog.getByLabel(/^Calf \(/)).toHaveValue('38.2');
    await dialog.getByLabel('Body fat (%)', { exact: true }).fill('19');
    await dialog.getByRole('button', { name: 'Save scan' }).click();
    await expect(dialog).toBeHidden();
    const kept = await admin.from('body_measurement_values').select('metric_key, value').eq('measurement_id', scan.data.id).order('metric_key');
    expect(kept.data).toEqual([{ metric_key: 'body_fat_pct', value: 19 }, { metric_key: `custom:${calf}`, value: 38.2 }]);
    // A new scan never offers the client's metric.
    await page.getByRole('button', { name: 'Add scan' }).click();
    await expect(page.getByRole('dialog', { name: 'Add a scan' }).getByLabel(/^Calf \(/)).toHaveCount(0);
  } finally {
    await teardown(s);
  }
});
