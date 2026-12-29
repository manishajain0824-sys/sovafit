import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';
import { browserToday, demoWorkspace, freshClient, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';
import { SIZES, auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// Flags (movement assessments step 4, boards AS9 and AS10), at phone, iPad and desktop sizes: flag the neck from the
// Overview's body map, see it in the amber chip and in the builder's reminder bar (a calendar workout and the
// "+ New workout" sheet), then resolve it. Screenshots go to FLAGS_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.FLAGS_SHOTS_DIR;
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

/** The UI audit's in-page rules (no sideways scroll, tap targets, overlaps, tiny text), on the page or a pop-up. */
async function audit(page: Page, size: Size, scope?: string) {
  // A pop-up opens with a light scale: a 44 px button measures 43 until that has finished.
  if (scope) await page.locator(scope).first().evaluate((el) => Promise.all((el.closest('dialog') ?? el).getAnimations({ subtree: true }).map((a) => a.finished)));
  // The whole page on a phone has no logo by design (UI_ALLOW in ui-audit-allowlist.ts).
  const allow = scope ? [] : [{ i: 0, rule: 'logo' }];
  const result = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow, ...(scope ? { scope } : {}) });
  expect(result.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
}

/** Home › Needs attention with every row shown. Other tests change this shared list, so "View all" can go by itself. */
async function showAllAttention(page: Page) {
  const showAll = page.getByRole('button', { name: /^View all \d+$/ });
  await expect(async () => {
    if (await showAll.isVisible()) await showAll.click({ timeout: 1000 });
    await expect(showAll).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test('a flag the client adds in the app tells the coach on Home and shows "added by" on her tab', async ({ page }) => {
      test.slow();
      const tag = unique();
      const workspaceId = await demoWorkspace(admin);
      const email = `you-tab-${tag}@example.com`;
      const user = await admin.auth.admin.createUser({ email, password: 'client-password-123', email_confirm: true, user_metadata: { first_name: 'Nora', last_name: `Vale ${tag}` } });
      if (user.error) throw user.error;
      const clientId = user.data.user.id;
      cleanup.push(() => admin.auth.admin.deleteUser(clientId));
      const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: clientId, role: 'client' });
      if (member.error) throw member.error;
      // The coach's own flag with a private note: the client never reads the note.
      const own = await admin
        .from('client_flags')
        .insert({ workspace_id: workspaceId, client_id: clientId, region: 'lower_back', side: 'centre', type: 'limitation', since: '2026-10-05', note: 'Private: disc history' });
      if (own.error) throw own.error;

      // The client, as the iPhone app does: adds a right knee pain with a note, and reads hers without the coach note.
      const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
      const signedIn = await phone.auth.signInWithPassword({ email, password: 'client-password-123' });
      if (signedIn.error) throw signedIn.error;
      const added = await phone.rpc('save_my_client_flag', {
        p_workspace_id: workspaceId, p_region: 'knee', p_side: 'R', p_type: 'pain', p_since: '2026-11-20', p_note: 'Sharp when I go deep in squats',
      });
      if (added.error) throw added.error;
      const mine = await phone.rpc('my_client_flags', { p_workspace_id: workspaceId });
      expect(JSON.stringify(mine.data)).not.toContain('Private');
      expect(mine.data).toHaveLength(2);

      // Home › Needs attention: "Nora added: Right knee · Pain" with her note, and View opens her tab.
      await signInAsCoach(page);
      await page.goto('/home');
      // Other tests share the demo workspace: find her row by her unique name, past "View all" if the list is long.
      await expect(page.getByRole('region', { name: 'Needs attention' })).toBeVisible();
      await showAllAttention(page);
      const row = page.getByRole('listitem').filter({ hasText: `Vale ${tag}` });
      await expect(row).toContainText('Nora added: Right knee · Pain');
      await expect(row).toContainText('“Sharp when I go deep in squats”');
      await shot(page, `${size}-7-home-notice`);
      // "View all" left the page scrolled down to her row; the audit measures the page from its top, title included.
      await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
      await audit(page, size);
      await row.getByRole('link', { name: /^View .*injuries and limitations$/ }).click();
      await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/limitations$`));

      // Her tab: the client-added flag says so, with her words; the coach's own note is still there for him.
      const card = page.getByTestId('flags-card');
      const rows = card.getByRole('list', { name: 'Open flags, newest first' }).getByRole('listitem');
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText('Right knee');
      await expect(rows.first()).toContainText('added by Nora');
      await expect(rows.first().getByTestId('flag-client-note')).toHaveText('Nora: “Sharp when I go deep in squats”');
      await expect(rows.nth(1)).toContainText('“Private: disc history”');
      await expect(rows.nth(1)).not.toContainText('added by');
      await expect(card.getByText('Nora sees these flags in the app, but never your notes.')).toBeVisible();
      await shot(page, `${size}-8-limitations-added-by`, true);
      await audit(page, size);

      // Seen: it leaves Needs attention.
      await expect.poll(async () => (await admin.from('client_flags').select('coach_seen_at').eq('client_id', clientId).eq('region', 'knee').single()).data?.coach_seen_at ?? null).not.toBeNull();
      await page.goto('/home');
      // Home is a shell page: wait for its data before looking for (the absence of) a row.
      await expect(page.getByRole('region', { name: 'Needs attention' })).toBeVisible();
      await showAllAttention(page);
      await expect(page.getByRole('listitem').filter({ hasText: `Vale ${tag}` }).filter({ hasText: 'added: Right knee' })).toHaveCount(0);
    });

    test('flag the neck from the Overview, see it on the chip and in the builder, then resolve it', async ({ page }) => {
      test.slow();
      const tag = unique();
      const workspaceId = await demoWorkspace(admin);
      const clientId = await freshClient(admin, workspaceId, 'Vera', `Kim ${tag}`);
      cleanup.push(async () => {
        await admin.from('workouts').delete().eq('client_id', clientId);
        await admin.auth.admin.deleteUser(clientId);
      });
      // An older open limitation, as on the boards.
      const knee = await admin
        .from('client_flags')
        .insert({ workspace_id: workspaceId, client_id: clientId, region: 'knee', side: 'L', type: 'limitation', since: '2026-09-02', note: 'No deep squats' });
      if (knee.error) throw knee.error;

      await signInAsCoach(page);
      await page.goto(`/clients/${clientId}`);
      const card = page.getByTestId('flags-card');
      await expect(card.getByRole('heading', { name: 'Limitations & injuries' })).toBeVisible();
      await expect(card.getByText('Left knee', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Injury: Left knee: no deep squats/ })).toBeVisible();
      if (size === 'phone') {
        // On a phone the card moves up, right under Today.
        const today = await page.getByRole('region', { name: 'Today', exact: true }).boundingBox();
        const flags = await card.boundingBox();
        const training = await page.locator('[aria-labelledby="training-heading"]').boundingBox();
        expect(flags!.y).toBeGreaterThan(today!.y);
        expect(flags!.y).toBeLessThan(training!.y);
      }

      // Tap the neck on the front figure: New flag opens on Neck, in the centre.
      // The figure is one button; a tap on it names the body part under the finger.
      // Scroll first: with the Program progression card above it, the figure can sit below the fold on a desktop.
      await card.locator('svg[data-view="front"]').scrollIntoViewIfNeeded();
      const neck = await card.locator('svg[data-view="front"] [data-region="neck.R"]').boundingBox();
      if (use.hasTouch) await page.touchscreen.tap(neck!.x + neck!.width / 2, neck!.y + neck!.height / 2);
      else await page.mouse.click(neck!.x + neck!.width / 2, neck!.y + neck!.height / 2);
      const sheet = page.getByRole('dialog', { name: 'New flag' });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole('combobox', { name: 'Body part' })).toHaveValue('neck');
      await expect(sheet.getByRole('radio', { name: 'Centre' })).toBeChecked();
      await expect(sheet.getByRole('radio', { name: 'Pain' })).toBeChecked();
      await sheet.getByLabel('Note (optional)').fill('Stiff after desk work');
      await shot(page, `${size}-2-new-flag`);
      await audit(page, size, 'dialog[open] form');
      await sheet.getByRole('button', { name: 'Save flag' }).click();
      await expect(sheet).toBeHidden();

      // The card numbers it first (newest), pins it on both figures, and the chip leads with it.
      await expect(card.getByRole('status')).toHaveText('Neck flagged.');
      const rows = card.getByRole('list', { name: 'Open flags, newest first' }).getByRole('listitem');
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText('Neck');
      await expect(rows.first()).toContainText('Pain');
      await expect(rows.first()).toContainText('“Stiff after desk work”');
      await expect(card.locator('[data-view="front"] [data-pin="1"]')).toHaveCount(1);
      await expect(card.locator('[data-view="back"] [data-pin="1"]')).toHaveCount(1);
      await expect(card.locator('[data-view="front"] [data-pin="2"]')).toHaveCount(1);
      const chip = page.getByRole('button', { name: /^Injury: Neck pain \+1 more/ });
      await expect(chip).toBeVisible();
      const saved = await admin.from('client_flags').select('region, side, type, note, status, since').eq('client_id', clientId).eq('region', 'neck');
      expect(saved.data).toEqual([{ region: 'neck', side: 'centre', type: 'pain', note: 'Stiff after desk work', status: 'open', since: await browserToday(page) }]);
      await page.evaluate(() => window.scrollTo(0, 0)); // back to the top: the audit checks the first screen
      await shot(page, `${size}-1-overview`, true);
      await audit(page, size);

      // The builder for her calendar workout: a slim amber reminder, open flags newest first.
      const workout = await admin
        .from('workouts')
        .insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: await browserToday(page), name: `Vera – Lower ${tag}` })
        .select('id')
        .single();
      if (workout.error) throw workout.error;
      await page.goto(`/clients/${clientId}/workouts/${workout.data.id}`);
      const reminder = page.getByTestId('flag-reminder');
      await expect(reminder).toHaveText(/^Vera: Neck pain \(\d{1,2} \w{3}\) · Left knee: no deep squats$/);
      await shot(page, `${size}-3-builder`);

      // "+ New workout" for her day: the same reminder in the sheet.
      await page.goto(`/clients/${clientId}/training`);
      await page.getByRole('button', { name: '+ Add workout' }).first().click();
      await page.getByRole('dialog', { name: 'Add a workout' }).getByRole('button', { name: /New workout/ }).click();
      const builder = page.getByRole('dialog', { name: 'New workout' });
      // It loads after the sheet opens (a server call), so allow it a moment.
      await expect(builder.getByTestId('flag-reminder')).toHaveText(/^Vera: Neck pain \(\d{1,2} \w{3}\) · Left knee: no deep squats$/, { timeout: 15_000 });
      await shot(page, `${size}-4-new-workout-sheet`);
      await audit(page, size, 'dialog[open]');

      // A tap on the reminder opens her Limitations & injuries tab, with the same flags card (board AS1).
      await page.goto(`/clients/${clientId}/workouts/${workout.data.id}`);
      await page.getByTestId('flag-reminder').click();
      await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/limitations$`));
      await expect(card.getByRole('list', { name: 'Open flags, newest first' }).getByRole('listitem')).toHaveCount(2);
      await shot(page, `${size}-6-limitations-tab`, true);
      await page.goto(`/clients/${clientId}`);

      // Resolve the neck: it moves under "Resolved (1)" and drops off the chip and the reminder.
      await card.getByRole('button', { name: 'Resolve Neck pain' }).click();
      await expect(card.getByRole('status')).toContainText('Neck moved to Resolved.');
      await expect(card.getByRole('button', { name: 'Resolved (1)' })).toBeVisible();
      await expect(rows).toHaveCount(1);
      await expect(page.getByRole('button', { name: /^Injury: Left knee: no deep squats$/ })).toBeVisible();
      await card.getByRole('button', { name: 'Resolved (1)' }).click();
      await expect(card.getByRole('button', { name: 'Reopen Neck pain' })).toBeVisible();
      await shot(page, `${size}-5-resolved`, true);
      const resolved = await admin.from('client_flags').select('status, resolved_on').eq('client_id', clientId).eq('region', 'neck').single();
      expect(resolved.data).toEqual({ status: 'resolved', resolved_on: await browserToday(page) });
      await page.goto(`/clients/${clientId}/workouts/${workout.data.id}`);
      await expect(page.getByTestId('flag-reminder')).toHaveText(/^Vera: Left knee: no deep squats$/);
    });
  });
}

test('the New flag map is a radio group: arrow keys pick the next body part, as the list does', async ({ page }) => {
  const tag = unique();
  const workspaceId = await demoWorkspace(admin);
  const clientId = await freshClient(admin, workspaceId, 'Kira', `Keys ${tag}`);
  cleanup.push(() => admin.auth.admin.deleteUser(clientId));
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}`);
  const card = page.getByTestId('flags-card');
  await expect(card.getByText('Nothing flagged.')).toBeVisible();
  // The keyboard opens the sheet with nothing picked yet.
  await card.getByRole('button', { name: 'Flag a body part on the back' }).press('Enter');
  const sheet = page.getByRole('dialog', { name: 'New flag' });
  await expect(sheet.getByRole('combobox', { name: 'Body part' })).toHaveValue('');
  await sheet.getByRole('button', { name: 'Save flag' }).click();
  await expect(sheet.getByText('Pick a body part.')).toBeVisible();

  await sheet.getByRole('radio', { name: 'Back' }).check();
  const map = sheet.getByRole('radiogroup', { name: /^Back of body/ });
  await map.getByRole('radio', { name: 'Left neck' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(map.getByRole('radio', { name: 'Right neck' })).toBeFocused();
  await expect(sheet.getByRole('combobox', { name: 'Body part' })).toHaveValue('neck');
  await page.keyboard.press('ArrowDown');
  await expect(map.getByRole('radio', { name: 'Left upper trap' })).toBeChecked();
  await expect(sheet.getByRole('combobox', { name: 'Body part' })).toHaveValue('upper_traps');
  await expect(sheet.getByRole('radio', { name: 'L', exact: true })).toBeChecked();
  // The list picks too, and the map follows (glute medius is on the back).
  await sheet.getByRole('combobox', { name: 'Body part' }).selectOption('glute_medius');
  await expect(map.getByRole('radio', { name: 'Left glute medius' })).toBeChecked();
  await sheet.getByRole('radio', { name: 'Injury' }).check();
  await sheet.getByRole('button', { name: 'Save flag' }).click();
  await expect(sheet).toBeHidden();
  await expect(card.getByRole('list', { name: 'Open flags, newest first' })).toContainText('Left glute medius');
  await expect(page.getByRole('button', { name: /^Injury: Left glute medius injury$/ })).toBeVisible();
});

test('flags the client pinned in the intake show on the Overview body map with their labels', async ({ page }) => {
  const tag = unique();
  const workspaceId = await demoWorkspace(admin);
  const email = `intake-map-${tag}@example.com`;
  const user = await admin.auth.admin.createUser({ email, password: 'client-password-123', email_confirm: true, user_metadata: { first_name: 'Ines', last_name: `Map ${tag}` } });
  if (user.error) throw user.error;
  const clientId = user.data.user.id;
  cleanup.push(() => admin.auth.admin.deleteUser(clientId));
  const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: clientId, role: 'client' });
  if (member.error) throw member.error;
  // The intake's "Show us where" saves through the same call as the You tab: a right shoulder, then a left knee.
  const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const signedIn = await phone.auth.signInWithPassword({ email, password: 'client-password-123' });
  if (signedIn.error) throw signedIn.error;
  for (const region of ['shoulders', 'knee'] as const) {
    const added = await phone.rpc('save_my_client_flag', {
      p_workspace_id: workspaceId, p_region: region, p_side: region === 'shoulders' ? 'R' : 'L', p_type: 'pain', p_since: '2026-11-20', p_note: '',
    });
    if (added.error) throw added.error;
  }

  await signInAsCoach(page);
  // An iPad in portrait: the Overview's card is narrow (numbered pins and a key).
  await page.setViewportSize({ width: 768, height: 1000 });
  await page.goto(`/clients/${clientId}`);
  const card = page.getByTestId('flags-card');
  // Newest first: the knee is 1, the shoulder 2; the front map names both, and the list matches its numbers.
  const front = card.getByRole('button', { name: 'Flag a body part on the front' });
  await expect(front).toHaveAccessibleDescription(/Flags here: 1\. Left knee · Pain, 2\. Right shoulder · Pain\./);
  await expect(card.locator('[data-view="front"] [data-pin="1"] title')).toHaveText('1. Left knee · Pain');
  await expect(card.locator('[data-view="front"] [data-pin="2"] title')).toHaveText('2. Right shoulder · Pain');
  const rows = card.getByRole('list', { name: 'Open flags, newest first' }).getByRole('listitem');
  await expect(rows.first()).toContainText('Left knee');
  await expect(rows.nth(1)).toContainText('Right shoulder');
  // A narrow card (this window): the same short labels in a key under the figures.
  await expect(card.getByTestId('flag-key')).toHaveText(/1L knee· Pain.*2R shoulder· Pain/);
  // A mouse over a pin shows its label.
  const pin = card.locator('[data-view="front"] [data-pin="2"] circle').first();
  const box = (await pin.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(card.getByTestId('pin-tip')).toHaveText('2. Right shoulder · Pain');

  // A 1440 px laptop: every label shows whole, beside the figures where it fits (the Limitations tab), else in the
  // key under them (the Overview's narrower card); never cut short.
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const path of [`/clients/${clientId}`, `/clients/${clientId}/limitations`]) {
    await page.goto(path);
    const flagsCard = page.getByTestId('flags-card');
    const shown = flagsCard.locator('[data-testid="flag-callout"], [data-testid="flag-key"] li').filter({ visible: true });
    await expect(shown.and(page.locator('[title="2. Right shoulder · Pain"]'))).toHaveText('2R shoulder· Pain');
    await expect(shown.and(page.locator('[title="1. Left knee · Pain"]'))).toBeVisible();
    const cut = await flagsCard.locator('[class*="calloutPart"]').evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0 && e.scrollWidth > e.clientWidth + 1).length);
    expect(cut).toBe(0);
  }
});
