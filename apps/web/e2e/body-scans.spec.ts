import { expect, test, type Page } from '@playwright/test';
import { SCAN_PRINTOUT_UPLOAD } from '../src/app/(coach)/clients/[clientId]/progress/scan-printout';
import { serviceClient, signInAsCoach } from './helpers';

// InBody scans on the client's Metrics tab, and the coach home's Needs attention "Scan due" rows. Every test seeds its own uniquely
// named client in the demo workspace and only looks at its own rows, so tests can run side by side.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { users: string[]; files: string[]; measures: string[] } = { users: [], files: [], measures: [] };
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  if (created.files.length) await admin.storage.from('scan-attachments').remove(created.files);
  // Deleting a client removes their scans with them.
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  for (const name of created.measures) await admin.from('custom_metrics').delete().eq('workspace_id', workspaceId).eq('name', name);
});

const MS_DAY = 86_400_000;
const isoDay = (d: Date) => new Intl.DateTimeFormat('en-CA').format(d);
const dayOffset = (n: number) => isoDay(new Date(Date.now() + n * MS_DAY));

async function newClient(joinedDaysAgo = 0): Promise<{ id: string; last: string }> {
  const last = `Scan${unique()}`;
  const u = await admin.auth.admin.createUser({
    email: `scan-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Body', last_name: last },
  });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin
    .from('workspace_members')
    .insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client', created_at: new Date(Date.now() - joinedDaysAgo * MS_DAY).toISOString() });
  if (m.error) throw m.error;
  return { id: u.data.user.id, last };
}

async function seedScan(
  clientId: string,
  daysAgo: number,
  values: Record<string, number>,
  o: { source?: 'coach' | 'client'; attachmentPath?: string } = {},
): Promise<string> {
  const r = await admin
    .from('body_measurements')
    .insert({ workspace_id: workspaceId, client_id: clientId, measured_on: dayOffset(-daysAgo), source: o.source ?? 'coach', attachment_path: o.attachmentPath ?? null })
    .select('id')
    .single();
  if (r.error) throw r.error;
  const v = await admin.from('body_measurement_values').insert(Object.entries(values).map(([metric_key, value]) => ({ measurement_id: r.data.id, metric_key, value })));
  if (v.error) throw v.error;
  return r.data.id;
}

/** Puts a printout file for this client in storage (as an earlier upload did) and returns its path. */
async function seedPrintout(clientId: string): Promise<string> {
  const path = `${workspaceId}/${clientId}/${crypto.randomUUID()}.pdf`;
  created.files.push(path);
  const up = await admin.storage.from('scan-attachments').upload(path, pdf(), { contentType: 'application/pdf' });
  if (up.error) throw up.error;
  return path;
}

/** The printout upload is off (head coach, 5 Dec 2026: "No print out for now"); its tests come back with the switch. */
const uploadOff = () => test.skip(!SCAN_PRINTOUT_UPLOAD, 'Printout upload is switched off (SCAN_PRINTOUT_UPLOAD)');

const pdf = (bytes = 600) => Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(bytes, 0x20), Buffer.from('\n%%EOF')]);

async function openForm(page: Page, clientId: string) {
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/metrics`);
  await page.getByRole('button', { name: 'Add scan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a scan' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const history = (page: Page) => page.getByRole('table', { name: /Scan history/ });

test('adding a scan with values (numbers only, no printout upload) shows it in the history and on the Body card', async ({ page }) => {
  const c = await newClient();
  // An earlier scan with a printout saved before the upload was switched off: still viewable.
  await seedScan(c.id, 20, { body_fat_pct: 22 }, { attachmentPath: await seedPrintout(c.id) });
  const dialog = await openForm(page, c.id);
  await expect(dialog.getByLabel(/^Printout/)).toHaveCount(0);
  await dialog.getByLabel('Body fat (%)', { exact: true }).fill('20.5');
  await dialog.getByLabel('BMI', { exact: true }).fill('24.1');
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog).toBeHidden();

  const row = history(page).getByRole('row').filter({ hasText: 'Body fat 20.5%' });
  await expect(row).toContainText('BMI 24.1');
  await expect(row).toContainText('Coach');
  await expect(row.getByRole('link', { name: 'View printout' })).toHaveCount(0);
  const old = history(page).getByRole('row').filter({ hasText: 'Body fat 22.0%' });
  const link = old.getByRole('link', { name: 'View printout' });
  await expect(link).toBeVisible();
  const file = await page.request.get((await link.getAttribute('href'))!);
  expect(file.status()).toBe(200);

  // The Body card shows the scan's value and the change; the metric's page still links the older scan's printout.
  const card = page.getByRole('list', { name: 'Body metrics' }).getByRole('link', { name: /^Body fat\s+20\.5\s*%\s+−1\.5% over 1 year\s+Today · InBody scan$/ });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.getByTestId('line-chart')).toBeVisible();
  // Two dots: the chosen (latest) one and the other.
  await expect(page.getByTestId('chart-point-active')).toHaveCount(1);
  await expect(page.getByTestId('chart-point')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /^View printout of the .+ scan$/ })).toHaveCount(1);

  const stored = await admin.from('body_measurements').select('attachment_path').eq('client_id', c.id).eq('measured_on', dayOffset(0)).single();
  if (stored.error) throw stored.error;
  expect(stored.data.attachment_path).toBeNull();
});

test('editing a scan that has a printout offers no replace or remove, and keeps the printout', async ({ page }) => {
  const c = await newClient();
  const path = await seedPrintout(c.id);
  const id = await seedScan(c.id, 5, { body_fat_pct: 22 }, { attachmentPath: path });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  await page.getByRole('button', { name: /^Edit scan of/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit scan' });
  await expect(dialog.getByLabel(/^Printout/)).toHaveCount(0);
  await expect(dialog.getByText('Remove the current printout')).toHaveCount(0);
  await dialog.getByLabel('Body fat (%)', { exact: true }).fill('21');
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog).toBeHidden();
  const row = history(page).getByRole('row').filter({ hasText: 'Body fat 21.0%' });
  await expect(row.getByRole('link', { name: 'View printout' })).toBeVisible();
  const stored = await admin.from('body_measurements').select('attachment_path').eq('id', id).single();
  if (stored.error) throw stored.error;
  expect(stored.data.attachment_path).toBe(path);
});

test('a client with one scan shows its value without a change', async ({ page }) => {
  const c = await newClient();
  await seedScan(c.id, 3, { body_fat_pct: 22 });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  await expect(page.getByRole('list', { name: 'Body metrics' }).getByRole('link', { name: /^Body fat\s+22\.0\s*%\s+.+ · InBody scan$/ })).toBeVisible();
});

test('editing a scan changes its values, and the date can not be in the future', async ({ page }) => {
  const c = await newClient();
  await seedScan(c.id, 5, { body_fat_pct: 22 });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  await page.getByRole('button', { name: /^Edit scan of/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit scan' });
  await expect(dialog.getByLabel('Body fat (%)', { exact: true })).toHaveValue('22');
  await dialog.getByLabel('Body fat (%)', { exact: true }).fill('80');
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog.getByText('Body fat (%) must be between 2 and 75.')).toBeVisible();
  await dialog.getByLabel('Body fat (%)', { exact: true }).fill('19');
  await dialog.getByLabel('Date').fill(dayOffset(5));
  await expect(dialog.getByText("The date can't be in the future.")).toBeVisible();
  await dialog.getByLabel('Date').fill(dayOffset(-4));
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog).toBeHidden();
  await expect(history(page).getByRole('row').filter({ hasText: 'Body fat 19.0%' })).toHaveCount(1);
  await expect(history(page).getByText('Body fat 22.0%')).toHaveCount(0);
});

test('deleting a scan asks first, removes its row and its printout file', async ({ page }) => {
  const c = await newClient();
  await seedScan(c.id, 5, { body_fat_pct: 22 }, { attachmentPath: await seedPrintout(c.id) });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  await page.getByRole('button', { name: /^Delete scan of/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this scan?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(history(page).getByRole('row')).toHaveCount(2); // header + the scan

  await page.getByRole('button', { name: /^Delete scan of/ }).click();
  await page.getByRole('dialog', { name: 'Delete this scan?' }).getByRole('button', { name: 'Delete scan' }).click();
  await expect(page.getByText('Scan deleted.')).toBeVisible();
  await expect(page.getByText('No scans yet.')).toBeVisible();

  const left = await admin.storage.from('scan-attachments').list(`${workspaceId}/${c.id}`);
  if (left.error) throw left.error;
  expect(left.data).toEqual([]);
});

test('the form shows only InBody sheet fields (no custom measures); a custom value already on a scan is kept on edit', async ({ page }) => {
  const c = await newClient();
  const name = `Waist${unique()}`;
  created.measures.push(name);
  const cm = await admin.from('custom_metrics').insert({ workspace_id: workspaceId, name, unit_label: 'in', min: 15, max: 80 }).select('id').single();
  if (cm.error) throw cm.error;
  await seedScan(c.id, 3, { body_fat_pct: 22, [`custom:${cm.data.id}`]: 32.5 });

  const dialog = await openForm(page, c.id);
  await expect(dialog.getByRole('button', { name: 'Manage custom measures' })).toHaveCount(0);
  await expect(dialog.getByLabel(`${name} (in)`, { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('BMR (kcal)', { exact: true })).toHaveCount(1);
  await expect(dialog.getByLabel(/Bicep/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: /^Edit scan of/ }).first().click();
  const edit = page.getByRole('dialog', { name: 'Edit scan' });
  await expect(edit.getByLabel(`${name} (in)`, { exact: true })).toHaveValue('32.5');
  await edit.getByLabel('Body fat (%)', { exact: true }).fill('21');
  await edit.getByRole('button', { name: 'Save scan' }).click();
  await expect(edit).toBeHidden();
  await expect(history(page).getByText(`${name} 32.5 in`)).toBeVisible();
  await expect(history(page).getByText('Body fat 21.0%')).toBeVisible();
});

test('visceral fat takes a whole number: "level 2" gets a clear message, "2" saves', async ({ page }) => {
  const c = await newClient();
  const dialog = await openForm(page, c.id);
  const field = dialog.getByLabel('Visceral fat level', { exact: true });
  await expect(field).toHaveAttribute('inputmode', 'numeric');
  await field.fill('level 2');
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog.getByText('Visceral fat level: enter a whole number from 1 to 20, like 2.')).toBeVisible();
  await field.fill('2');
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog).toBeHidden();
  await expect(history(page).getByText('Visceral fat level 2')).toBeVisible();
});

test('Choose fields turns on segmental lean for the workspace', async ({ page }) => {
  const c = await newClient();
  const before = await admin.from('scan_field_settings').select('fields').eq('workspace_id', workspaceId).maybeSingle();
  try {
    const dialog = await openForm(page, c.id);
    await expect(dialog.getByText('Segmental lean')).toHaveCount(0);
    await dialog.getByLabel('Weight (kg)', { exact: true }).fill('80');
    await dialog.getByRole('button', { name: 'Choose fields' }).click();
    // Its own view: one Back / Save fields pair, no scan form underneath.
    const chooser = page.getByRole('dialog', { name: 'Choose InBody fields' });
    await expect(chooser.getByRole('button', { name: 'Save scan' })).toHaveCount(0);
    await expect(chooser.getByLabel('Body fat (%)')).toBeChecked();
    await expect(chooser.getByLabel('InBody score')).not.toBeChecked();
    for (const part of ['right arm', 'left arm', 'trunk', 'right leg', 'left leg']) await chooser.getByLabel(`Segmental lean: ${part} (kg)`).check();
    await chooser.getByRole('button', { name: 'Save fields' }).click();
    const back = page.getByRole('dialog', { name: 'Add a scan' });
    await expect(back).toBeVisible();
    // What was typed before choosing is still there.
    await expect(back.getByLabel('Weight (kg)', { exact: true })).toHaveValue('80');
    await back.getByText('Segmental lean').click();
    await back.getByLabel(/^Trunk lean/).fill('25.4');
    await back.getByRole('button', { name: 'Save scan' }).click();
    await expect(back).toBeHidden();
    await expect(history(page).getByText(/Trunk lean 25\.4/)).toBeVisible();
    const saved = await admin.from('scan_field_settings').select('fields').eq('workspace_id', workspaceId).single();
    expect(saved.data?.fields).toContain('seg_lean_trunk_kg');
  } finally {
    // Leave the demo workspace as it was for the other tests.
    if (before.data) await admin.from('scan_field_settings').update({ fields: before.data.fields }).eq('workspace_id', workspaceId);
    else await admin.from('scan_field_settings').delete().eq('workspace_id', workspaceId);
  }
});

test("a client's own InBody scan shows in the coach's history as entered by the client", async ({ page }) => {
  const c = await newClient();
  await seedScan(c.id, 1, { weight_kg: 81.2, body_fat_pct: 19.8, smm_kg: 36.1, visceral_fat: 6 }, { source: 'client' });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  const row = history(page).getByRole('row').filter({ hasText: 'Logged by client' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Body fat 19.8%');
  await expect(row).toContainText('Visceral fat level 6');
  await expect(row.getByRole('button', { name: /^Edit scan of/ })).toHaveCount(0);
  await expect(row.getByRole('button', { name: /^Add a new scan instead of/ })).toHaveText('New scan');
});

test('a 6 MB PDF is refused with the exact message, and so is a fake PDF', async ({ page }) => {
  uploadOff();
  const c = await newClient();
  const dialog = await openForm(page, c.id);
  const file = dialog.getByLabel(/^Printout/);
  await file.setInputFiles({ name: 'big.pdf', mimeType: 'application/pdf', buffer: pdf(6 * 1024 * 1024) });
  await expect(dialog.getByRole('alert').filter({ hasText: 'Printouts must be an image or a PDF under 5 MB.' })).toBeVisible();
  await dialog.getByLabel('Body fat (%)', { exact: true }).fill('20');
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog).toBeVisible();
  await file.setInputFiles({ name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not really a pdf') });
  await expect(dialog.getByRole('alert').filter({ hasText: 'Printouts must be an image or a PDF under 5 MB.' })).toBeVisible();
  await file.setInputFiles({ name: 'ok.pdf', mimeType: 'application/pdf', buffer: pdf() });
  await expect(dialog.getByText('Printouts must be an image or a PDF under 5 MB.')).toHaveCount(0);
});

test('a client-entered weight can be deleted but not edited: Add a new scan instead', async ({ page }) => {
  const c = await newClient();
  await seedScan(c.id, 2, { weight_kg: 80 }, { source: 'client' });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  const row = history(page).getByRole('row').filter({ hasText: 'Logged by client' });
  await expect(row).toBeVisible();
  await expect(row.getByRole('button', { name: /^Edit scan of/ })).toHaveCount(0);
  await expect(row.getByRole('button', { name: /^Add a new scan instead of/ })).toHaveText('New scan');
  await row.getByRole('button', { name: /^Add a new scan instead/ }).click();
  await expect(page.getByRole('dialog', { name: 'Add a scan' })).toBeVisible();
});

test('coach home lists an overdue client, and Add scan opens the form', async ({ page }) => {
  const due = await newClient(40);
  const fresh = await newClient(40);
  await seedScan(fresh.id, 5, { body_fat_pct: 20 });
  const old = await newClient(60);
  await seedScan(old.id, 45, { body_fat_pct: 20 });
  // Only the client's own weight entry in the last days: it does not count as a scan, so they are still listed.
  const selfLogged = await newClient(40);
  await seedScan(selfLogged.id, 2, { weight_kg: 80 }, { source: 'client' });
  const removed = await newClient(40);
  const gone = await admin.from('workspace_members').delete().eq('workspace_id', workspaceId).eq('user_id', removed.id);
  if (gone.error) throw gone.error;
  await signInAsCoach(page);
  await page.goto('/home');
  const group = page.getByRole('region', { name: 'Needs attention' });
  await expect(group).toBeVisible();
  // "Scan due" narrows the list to clients due a scan, with that as the reason (other reasons count as "+n more").
  const scanDue = group.getByRole('button', { name: /^Scan due \d+$/ });
  await scanDue.click();
  // The list has narrowed before "View all" is looked for (the unfiltered list may have one that then goes).
  await expect(scanDue).toHaveAttribute('aria-pressed', 'true');
  const showAll = group.getByRole('button', { name: /^View all \d+$/ });
  if (await showAll.count()) await showAll.click();
  await expect(group.locator('li').filter({ hasText: due.last })).toContainText('No body scan yet');
  await expect(group.locator('li').filter({ hasText: old.last })).toContainText(/Last body scan 4\d days ago/);
  await expect(group.locator('li').filter({ hasText: fresh.last })).toHaveCount(0);
  await expect(group.locator('li').filter({ hasText: selfLogged.last })).toContainText('No body scan yet');
  await expect(group.locator('li').filter({ hasText: removed.last })).toHaveCount(0);

  await group.locator('li').filter({ hasText: due.last }).getByRole('link', { name: /^Add scan for/ }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${due.id}`));
  await expect(page.getByRole('dialog', { name: 'Add a scan' })).toBeVisible();
  await expect(page).not.toHaveURL(/scan=1/);
});

test('a save whose answer never arrives keeps the uploaded printout (it may have been saved)', async ({ page }) => {
  uploadOff();
  const c = await newClient();
  const dialog = await openForm(page, c.id);
  await dialog.getByLabel('Body fat (%)', { exact: true }).fill('20');
  await dialog.getByLabel(/^Printout/).setInputFiles({ name: 'inbody.pdf', mimeType: 'application/pdf', buffer: pdf() });
  // The browser loses the connection when it sends the save (the server action call).
  await page.route(`**/clients/${c.id}/metrics*`, (route) => (route.request().headers()['next-action'] ? route.abort() : route.continue()));
  await dialog.getByRole('button', { name: 'Save scan' }).click();
  await expect(dialog.getByRole('alert')).toContainText("Couldn't save the scan");
  await expect.poll(async () => (await admin.storage.from('scan-attachments').list(`${workspaceId}/${c.id}`)).data?.length).toBe(1);
  // Nothing removes it afterwards either.
  await page.waitForTimeout(1000);
  const left = await admin.storage.from('scan-attachments').list(`${workspaceId}/${c.id}`);
  expect(left.data).toHaveLength(1);
  created.files.push(`${workspaceId}/${c.id}/${left.data![0]!.name}`);
});

test('older scans count once the range is All, and the metric chart is keyboard-reachable', async ({ page }) => {
  const c = await newClient();
  await seedScan(c.id, 400, { body_fat_pct: 24 });
  await seedScan(c.id, 380, { body_fat_pct: 23 });
  await seedScan(c.id, 3, { body_fat_pct: 21 });
  await signInAsCoach(page);
  await page.goto(`/clients/${c.id}/metrics`);
  const cards = page.getByRole('list', { name: 'Body metrics' });
  await expect(cards.getByRole('link', { name: /^Body fat\s+21\.0\s*%\s/ })).toBeVisible();
  await page.getByRole('list', { name: 'Range' }).getByRole('button', { name: 'All' }).click();
  await expect(page).toHaveURL(/[?&]range=all/);
  await cards.getByRole('link', { name: /^Body fat\s+21\.0\s*%\s+−3\.0% over all time\s/ }).click();
  const chart = page.getByTestId('line-chart');
  await expect(page.getByTestId('chart-point')).toHaveCount(2);
  // One tab stop; the arrow keys move between the three points.
  await chart.focus();
  const read = page.getByTestId('chart-readout');
  const before = await read.innerText();
  await chart.press('ArrowLeft');
  await expect(read).not.toHaveText(before);
});

test.describe('scan history on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('each scan is a card with its values in two columns and Edit / Delete behind ⋯', async ({ page }) => {
    test.slow();
    const c = await newClient();
    await seedScan(c.id, 12, { weight_kg: 70, body_fat_pct: 27 }, { source: 'client' });
    await seedScan(c.id, 5, { weight_kg: 69.4, body_fat_pct: 26.2, smm_kg: 27.9, visceral_fat: 6 });
    await signInAsCoach(page);
    await page.goto(`/clients/${c.id}/metrics`);

    // No table on a phone: a list of cards, newest first.
    expect(page.viewportSize()!.width).toBeLessThan(600);
    await expect(history(page)).toBeHidden();
    const cards = page.getByRole('list', { name: 'Scan history, newest first' }).getByRole('listitem');
    await expect(cards).toHaveCount(2);
    const newest = cards.nth(0);
    await expect(newest).toContainText('Entered by you');
    await expect(newest).toContainText('Weight');
    await expect(newest).toContainText('69.4 kg');
    // The change from the scan before: in full on the first value, short after it.
    await expect(newest).toContainText('−0.6 since');
    await expect(newest).toContainText('−0.8');
    await expect(cards.nth(1)).toContainText(`Entered by Body ${c.last}`);

    // Values sit in two columns: Weight and Body fat side by side.
    const weight = (await newest.getByText('Weight', { exact: true }).boundingBox())!;
    const fat = (await newest.getByText('Body fat', { exact: true }).boundingBox())!;
    expect(Math.abs(weight.y - fat.y)).toBeLessThan(4);
    expect(fat.x).toBeGreaterThan(weight.x + 100);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

    // ⋯ holds Edit and Delete (no small links on the card).
    await expect(newest.getByRole('button', { name: /^(Edit|Delete) scan of/ })).toHaveCount(0);
    const more = newest.getByRole('button', { name: /^More for the .+ scan$/ });
    const moreBox = (await more.boundingBox())!;
    expect(moreBox.height).toBeGreaterThanOrEqual(44);
    expect(moreBox.width).toBeGreaterThanOrEqual(44);
    await more.tap();
    await expect(newest.getByRole('menuitem')).toHaveText(['Edit scan', 'Delete scan…']);
    await newest.getByRole('menuitem', { name: 'Edit scan' }).tap();
    await expect(page.getByRole('dialog', { name: 'Edit scan' })).toBeVisible();
    await page.getByRole('dialog', { name: 'Edit scan' }).getByRole('button', { name: 'Cancel' }).tap();

    // The client's own entry offers a new scan instead of Edit.
    await cards.nth(1).getByRole('button', { name: /^More for the .+ scan$/ }).tap();
    await expect(cards.nth(1).getByRole('menuitem')).toHaveText(['Add a new scan instead', 'Delete scan…']);
    await page.keyboard.press('Escape');

    // Delete still asks first.
    await more.tap();
    await newest.getByRole('menuitem', { name: 'Delete scan…' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Delete this scan?' });
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    await expect(cards).toHaveCount(2);
    await more.tap();
    await newest.getByRole('menuitem', { name: 'Delete scan…' }).tap();
    await dialog.getByRole('button', { name: 'Delete scan' }).tap();
    await expect(page.getByText('Scan deleted.')).toBeVisible();
    await expect(cards).toHaveCount(1);
  });

  test('a tablet keeps the table', async ({ page }) => {
    const c = await newClient();
    await seedScan(c.id, 3, { weight_kg: 71 });
    await page.setViewportSize({ width: 820, height: 1180 });
    await signInAsCoach(page);
    await page.goto(`/clients/${c.id}/metrics`);
    await expect(history(page)).toBeVisible();
    await expect(page.getByRole('list', { name: 'Scan history, newest first' })).toBeHidden();
  });
});
