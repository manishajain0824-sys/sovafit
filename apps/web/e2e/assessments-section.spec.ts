import { randomInt } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, freshClient } from './assign-helpers';
import { WEB_URL, serviceClient, signInAsCoach as signIn } from './helpers';

// The Assessments section (boards AS1–AS6, approved 2026-11-23) at iPhone 390, iPad 820 and desktop 1280: the menu item
// (below Community; the first tile in More on an iPhone), Corrective and Forms moved out of Library (old addresses
// redirect), "Run an assessment" for someone not in the app yet with the Limitations & injuries step, In person and
// Add to client (their Initial, "Done in person", with Undo), an in-person one filed under Past cycles when the client
// already has an Initial, the Clients tab's order, and Home › Needs attention's Assessments chip.
// AS_SHOTS=<dir> saves screenshots there, for a "use it like a coach" review; AS_THEME=light|dark picks the theme
// (else the default, dark). Fictional names only.

const admin = serviceClient();
const createdUsers: string[] = [];
const createdAssessments: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (createdAssessments.length) await admin.from('assessments').delete().in('id', createdAssessments);
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

const THEME = process.env.AS_THEME;
async function signInAsCoach(page: Page) {
  await signIn(page);
  if (THEME === 'light' || THEME === 'dark') await page.context().addCookies([{ name: 'ct-theme', value: THEME, url: WEB_URL }]);
}

// Two sizes run side by side and may start in the same millisecond: a random part keeps their names apart.
const stamp = () => `${String(Date.now() % 100000).padStart(5, '0')}${randomInt(100, 1000)}`;

async function newClient(first: string, last: string): Promise<{ id: string; name: string }> {
  const id = await freshClient(admin, workspaceId, first, last);
  createdUsers.push(id);
  return { id, name: `${first} ${last}` };
}

async function shot(page: Page, name: string) {
  const dir = process.env.AS_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}${THEME ? `-${THEME}` : ''}.png`), fullPage: true });
}

async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** An in-person Initial run straight in the database (service role), finished, with one rating. */
async function savedInPerson(personName: string): Promise<string> {
  const def = await admin.from('assessment_test_definitions').select('id').eq('test_key', 'overhead_squat').is('workspace_id', null).order('version', { ascending: false }).limit(1).single();
  if (def.error) throw def.error;
  const a = await admin
    .from('assessments')
    .insert({ workspace_id: workspaceId, client_id: null, cycle_id: null, slot: 'initial', person_name: personName, assessed_on: new Date().toISOString().slice(0, 10) })
    .select('id')
    .single();
  if (a.error) throw a.error;
  createdAssessments.push(a.data.id);
  const t = await admin.from('assessment_tests').insert({ workspace_id: workspaceId, assessment_id: a.data.id, position: 0, definition_id: def.data.id, test_key: 'overhead_squat', definition_version: 1, definition: {} }).select('id').single();
  if (t.error) throw t.error;
  await admin.from('assessment_tests').update({ status: 'done' }).eq('id', t.data.id);
  const done = await admin.from('assessments').update({ status: 'done', score: 70 }).eq('id', a.data.id);
  if (done.error) throw done.error;
  return a.data.id;
}

const SIZES = [
  { size: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'ipad', use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const;

for (const { size, use } of SIZES) {
  test.describe(`Assessments section at ${size}`, () => {
    test.use(use);

    test('the menu has Assessments (More on an iPhone); Library keeps three; old Corrective and Forms links redirect', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto('/home');
      if (size === 'phone') {
        // The dev server's badge sits on the More tab (local runs only).
        await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));
        await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: 'More' }).click();
        const more = page.getByRole('dialog', { name: 'More' });
        const tiles = more.locator('a[aria-label]:visible');
        await expect(tiles.first()).toHaveAttribute('aria-label', 'Assessments');
        await shot(page, `${size}-AS1-more`);
        await tiles.first().click();
      } else {
        const nav = page.getByRole('navigation', { name: 'Main' });
        // Home is a shell page: the menu draws once the browser has checked the session.
        await expect(nav.getByRole('link', { name: 'Assessments' })).toBeVisible();
        const labels = await nav.locator('a:visible, button:visible').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
        expect(labels.slice(-2)).toEqual(['Assessments', 'Coaching Plans']);
        await nav.getByRole('link', { name: 'Assessments' }).click();
      }
      await expect(page).toHaveURL(/\/assessments$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Assessments' })).toBeVisible();
      await expect(page.getByTestId('run-hero')).toBeVisible();
      const tabs = page.getByRole('navigation', { name: 'Assessments sections' });
      await expect(tabs.getByRole('link')).toHaveText([/^Clients/, /^In person/, 'InBody scans', 'Corrective', 'Forms']);
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS2-clients`);

      // Old addresses keep working.
      await page.goto('/forms?view=filled');
      await expect(page).toHaveURL(/\/assessments\/forms\?view=filled$/);
      await expect(tabs.getByRole('link', { name: 'Forms' })).toHaveAttribute('aria-current', 'page');
      await shot(page, `${size}-AS3-forms`);
      await page.goto('/corrective/templates');
      await expect(page).toHaveURL(/\/assessments\/corrective\/templates$/);
      await expect(page.getByRole('navigation', { name: 'Corrective sections' }).getByRole('link', { name: /^Templates · \d+$/ })).toHaveAttribute('aria-current', 'page');
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS3-corrective`);
    });

    test('run an Initial for someone new with the Limitations & injuries step, then Add to client: their Initial, done in person; Undo', async ({ page }) => {
      test.slow();
      const s = stamp();
      const person = `Wren Halloway${s}`;
      const client = await newClient('Wren', `Halloway${s}`);
      await signInAsCoach(page);
      await page.goto('/assessments');

      // The box: a name that isn't a client is offered as a new person.
      const start = page.getByTestId('run-hero-start');
      await expect(start).toHaveAttribute('aria-disabled', 'true');
      const box = page.getByTestId('run-hero-input');
      await box.fill(`New ${person}`);
      const option = page.getByRole('option', { name: new RegExp(`New person: “New ${person}”`) });
      await expect(option).toBeVisible();
      await shot(page, `${size}-AS4-who`);
      await option.click();
      await start.click();
      const pick = page.getByRole('dialog', { name: 'Initial · pick tests' });
      await pick.getByRole('checkbox', { name: 'Overhead squat', exact: true }).check();
      await pick.getByRole('button', { name: 'Start · 1 test' }).click();
      await page.getByRole('dialog', { name: 'Before the tests' }).getByRole('button', { name: 'Start tests' }).click();
      await expect(page).toHaveURL(/\/assessments\/run\/[0-9a-f-]{36}$/);
      const runId = page.url().split('/').at(-1)!;
      createdAssessments.push(runId);
      await expect(page.getByText('New person', { exact: true })).toBeVisible();
      await page.getByRole('group', { name: 'Cave in (valgus), left', exact: true }).getByRole('button', { name: 'Severe' }).click();
      await expect(page.getByText('Draft saved')).toBeVisible();
      await shot(page, `${size}-AS4-test`);

      // Limitations & injuries is a step before the summary: a flag on the body map stays with this assessment.
      await page.getByRole('button', { name: 'Next: Limitations & injuries' }).click();
      const step = page.getByTestId('assessment-limitations-step');
      await expect(step.getByRole('heading', { level: 1, name: 'Limitations & injuries' })).toBeVisible();
      await expect(step.getByText('step 3 of 4')).toBeVisible();
      await step.getByRole('button', { name: '+ Flag' }).click();
      const sheet = page.getByRole('dialog', { name: 'New flag' });
      await sheet.getByRole('combobox', { name: 'Body part' }).selectOption('knee');
      await sheet.getByRole('radio', { name: 'Limitation' }).click();
      await sheet.getByLabel('Note (optional)').fill('Old ACL repair');
      await sheet.getByRole('button', { name: 'Save flag' }).click();
      await expect(sheet).toBeHidden();
      await expect(step.getByTestId('flags-card')).toContainText('Old ACL repair');
      await shot(page, `${size}-AS4-limitations-step`);
      const flags = await admin.from('client_flags').select('client_id, assessment_id, region').eq('assessment_id', runId);
      expect(flags.data).toEqual([{ client_id: null, assessment_id: runId, region: 'knee' }]);
      await page.getByRole('button', { name: 'Next: Summary' }).click();
      await expect(page.getByTestId('assessment-findings')).toBeVisible();
      // The suggested workout: confirm one muscle, and its exercise is already picked.
      await page.getByTestId('mark-glute_medius-under').getByRole('button', { name: 'Confirm left Glute medius' }).click();
      await page.getByTestId('pick-exercises').click();
      await expect(page).toHaveURL(new RegExp(`/assessments/run/${runId}/exercises$`));
      const workout = page.getByTestId('assessment-exercises');
      await expect(workout.getByRole('heading', { level: 1, name: 'Suggested workout' })).toBeVisible();
      await expect(workout.getByTestId('workout-under').getByTestId('workout-row').first()).toContainText('Glute medius');
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS4-suggested-workout`);
      // Untouched, it is not saved yet: "Finish" saves it with the assessment.
      const listed = await workout.getByTestId('workout-row').count();
      const before = await admin.from('assessment_exercise_picks').select('exercise_id').eq('assessment_id', runId);
      expect(before.error).toBeNull();
      expect(before.data).toEqual([]);
      await page.getByTestId('suggested-main').click();
      await expect(page.getByTestId('assessment-summary')).toBeVisible();
      const finished = await admin.from('assessments').select('status, assessment_exercise_picks (exercise_id)').eq('id', runId).single();
      expect(finished.error).toBeNull();
      expect(finished.data!.status).toBe('done');
      expect(new Set(finished.data!.assessment_exercise_picks.map((p) => p.exercise_id)).size).toBe(listed);
      await expect(page.getByText(/Not linked yet/)).toBeVisible();
      await expect(page.getByTestId('flags-card')).toContainText('Old ACL repair');
      // Not in the app: nothing about what they see, and the workout is kept with the assessment.
      await expect(page.getByTestId('flags-card')).not.toContainText('sees these flags in the app');
      await expect(page.getByTestId('report-suggested')).toContainText('Kept with this assessment.');
      await expect(page.getByTestId('report-suggested').getByRole('link', { name: 'Change exercises' })).toBeVisible();
      await shot(page, `${size}-AS4-report`);
      // Cleanup of this one: it is under another name than the client.
      await admin.from('assessments').delete().eq('id', runId);

      // In person: one saved under the client's own name.
      const saved = await savedInPerson(person);
      await page.goto('/assessments/in-person');
      const row = page.getByTestId('in-person-row').filter({ hasText: person });
      await expect(row).toContainText('Not linked');
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS3-in-person`);
      await row.getByTestId('add-to-client').click();
      const dialog = page.getByRole('dialog', { name: `Add ${person} to a client` });
      // The client with the same name is picked already; the assessment is ticked.
      await expect(dialog.getByRole('radio', { name: new RegExp(client.name) })).toBeChecked();
      await expect(dialog.getByRole('checkbox', { name: /Initial assessment/ })).toBeChecked();
      await expect(dialog).toContainText('Becomes their Initial, marked “Done in person”');
      // The pop-up has finished opening (a screenshot mid-animation shows it see-through).
      await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
      await page.waitForTimeout(300);
      await shot(page, `${size}-AS5-add-to-client`);
      await dialog.getByTestId('add-to-client-confirm').click();
      await expect(page.getByText(`Added to ${client.name}`)).toBeVisible();
      const linked = await admin.from('assessments').select('client_id, in_person, slot').eq('id', saved).single();
      expect(linked.data).toEqual({ client_id: client.id, in_person: true, slot: 'initial' });

      // Undo puts it back in In person.
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect.poll(async () => (await admin.from('assessments').select('client_id').eq('id', saved).single()).data?.client_id ?? null).toBeNull();
      await expect(page.getByTestId('in-person-row').filter({ hasText: person })).toBeVisible();

      // Again, and this time keep it: on her page it is her Initial, done in person; Retest 1 is due 28 days later.
      await page.getByTestId('in-person-row').filter({ hasText: person }).getByTestId('add-to-client').click();
      await page.getByRole('dialog', { name: `Add ${person} to a client` }).getByTestId('add-to-client-confirm').click();
      await expect(page.getByText(`Added to ${client.name}`)).toBeVisible();
      await page.goto(`/clients/${client.id}/limitations`);
      const initial = page.getByTestId('slot-initial');
      await expect(initial).toContainText('Done in person');
      await expect(page.getByTestId('slot-retest_1')).toContainText(/Due \d{1,2} \w{3}/);
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS5-client-page`);
    });

    test('Clients is sorted by what needs doing; Home › Needs attention has an Assessments chip', async ({ page }) => {
      const s = stamp();
      // Joined five days ago, no Initial: "Initial not done" on both screens.
      const late = await newClient('Pell', `Ravensworth${s}`);
      await admin.from('workspace_members').update({ created_at: new Date(Date.now() - 5 * 86_400_000).toISOString() }).eq('user_id', late.id).eq('workspace_id', workspaceId);
      await signInAsCoach(page);
      await page.goto('/assessments');
      const rows = page.getByTestId('assessment-client-row');
      await expect(rows.filter({ hasText: late.name })).toContainText('Initial not done');
      await expect(rows.filter({ hasText: late.name })).toContainText('Joined 5 days ago');
      await expect(rows.filter({ hasText: late.name }).getByTestId('client-assessment-action')).toHaveText(size === 'phone' ? 'Start' : 'Start Initial');
      await page.goto('/home');
      const chip = page.getByRole('group', { name: 'Filter Needs attention' }).getByRole('button', { name: /^Assessments \d+$/ });
      await chip.click();
      // The list is filtered before looking for View all (it can go away as the filter applies).
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(/needs=assessments/);
      // Other tests' clients can push a row past the first few: show them all.
      const showAll = page.getByRole('button', { name: /^View all/ });
      if (await showAll.isVisible()) await showAll.dispatchEvent('click', undefined, { timeout: 5_000 }).catch(() => {});
      const row = page.getByRole('list', { name: 'Clients who need attention' }).getByRole('listitem').filter({ hasText: late.name });
      await expect(row).toContainText('Initial not done · joined 5 days ago');
      await shot(page, `${size}-AS6-home`);
      await row.getByRole('link', { name: `Start Initial for ${late.name}` }).click();
      await expect(page.getByRole('dialog', { name: 'Initial · pick tests' })).toBeVisible();

      // Retest 1 due (28 days after the Initial): "Start Retest 1" opens the retest straight away, as AS6 draws it.
      const due = await newClient('Tamsin', `Oakes${s}`);
      const cycle = await admin.from('assessment_cycles').insert({ workspace_id: workspaceId, client_id: due.id, number: 1 }).select('id').single();
      const initial = await admin
        .from('assessments')
        .insert({ workspace_id: workspaceId, client_id: due.id, cycle_id: cycle.data!.id, slot: 'initial', assessed_on: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10) })
        .select('id')
        .single();
      await admin.from('assessments').update({ status: 'done', score: 75 }).eq('id', initial.data!.id);
      await page.goto('/home?needs=assessments');
      await expect(page.getByRole('list', { name: 'Clients who need attention' })).toBeVisible();
      // Other tests' clients can push a row past the first few: show them all.
      const showAll2 = page.getByRole('button', { name: /^View all/ });
      if (await showAll2.isVisible()) await showAll2.dispatchEvent('click', undefined, { timeout: 5_000 }).catch(() => {});
      const dueRow = page.getByRole('list', { name: 'Clients who need attention' }).getByRole('listitem').filter({ hasText: due.name });
      await expect(dueRow).toContainText(/Retest 1 due · Initial \d{1,2} \w{3}/);
      await dueRow.getByRole('link', { name: `Start Retest 1 for ${due.name}` }).click();
      await expect(page.getByRole('dialog', { name: 'Retest 1 · pick tests' })).toBeVisible();
    });

    if (size === 'desktop') {
      test('a client who already has an Initial keeps theirs; the in-person one goes under Past cycles', async ({ page }) => {
        test.slow();
        const s = stamp();
        const client = await newClient('Odile', `Marsh${s}`);
        // Her own Initial, run on her page.
        const cycle = await admin.from('assessment_cycles').insert({ workspace_id: workspaceId, client_id: client.id, number: 1 }).select('id').single();
        const own = await admin
          .from('assessments')
          .insert({ workspace_id: workspaceId, client_id: client.id, cycle_id: cycle.data!.id, slot: 'initial', assessed_on: new Date().toISOString().slice(0, 10) })
          .select('id')
          .single();
        await admin.from('assessments').update({ status: 'done', score: 80 }).eq('id', own.data!.id);
        const saved = await savedInPerson(client.name);
        await signInAsCoach(page);
        await page.goto('/assessments/in-person');
        await page.getByTestId('in-person-row').filter({ hasText: client.name }).getByTestId('add-to-client').click();
        const dialog = page.getByRole('dialog', { name: `Add ${client.name} to a client` });
        await expect(dialog).toContainText('theirs stays, this one goes under Past cycles');
        await dialog.getByTestId('add-to-client-confirm').click();
        await expect(page.getByText(`Added to ${client.name}`)).toBeVisible();
        const filed = await admin.from('assessments').select('assessment_cycles (number)').eq('id', saved).single();
        expect(filed.data?.assessment_cycles?.number).toBe(0);
        await page.goto(`/clients/${client.id}/limitations`);
        await expect(page.getByTestId('slot-initial')).not.toContainText('Done in person');
        await expect(page.getByText('Past cycles')).toBeVisible();
        await expect(page.getByText('Done in person').first()).toBeVisible();
        await shot(page, `${size}-AS5-past-cycle`);
      });

    }
  });
}
