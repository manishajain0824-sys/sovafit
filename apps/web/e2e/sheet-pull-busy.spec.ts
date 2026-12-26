import { expect, test, type Page } from '@playwright/test';
import { deleteCoach, demoWorkspace, newCoachWithClient, signInAs, unique } from './assign-helpers';
import { serviceClient, settle, showInvites, signInAsCoach } from './helpers';

// Pop-ups that are saving must not close under the coach (x, Esc), and a name typed in the invite window closes with
// one x. The server is slowed down on purpose so the save is still running when the coach tries to close.

const admin = serviceClient();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Holds every server action back until `release()` is called. */
async function holdActions(page: Page) {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  await page.route('**/*', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) await gate;
    await route.continue().catch(() => undefined);
  });
  return open;
}

/** Presses Esc from inside the page as soon as a pop-up's button or result reads `word`: a few ms later the pop-up had caught up anyway. */
async function escWhenShown(page: Page, word: string) {
  await page.evaluate((text) => {
    const seen = new MutationObserver(() => {
      const shown = [...document.querySelectorAll('dialog[open] button, dialog[open] [role="status"], [role="alertdialog"] button')].find((b) => b.textContent?.includes(text));
      if (!shown) return;
      seen.disconnect();
      shown.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      document.body.dataset.escPressed = '1';
    });
    seen.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, word);
}

test.describe('Customize metrics: saving keeps the sheet open', () => {
  test.use({ viewport: { width: 1280, height: 860 } });
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize metrics' });

  async function withMetric(page: Page, email: string, clientId: string) {
    await signInAs(page, email);
    await page.goto(`/clients/${clientId}/metrics?sheet=customize-metrics`);
    await sheet(page).getByRole('button', { name: '+ New metric' }).click();
    const form = sheet(page).getByRole('form', { name: 'New metric' });
    await form.getByLabel('Metric name').fill('Leg mass');
    await form.getByLabel('Measured as').selectOption('weight');
    await form.getByLabel(/Smallest value/).fill('10');
    await form.getByLabel(/Largest value/).fill('100');
    await sheet(page).getByRole('button', { name: 'Add metric' }).click();
    await expect(sheet(page).getByText(/Leg mass added/)).toBeVisible();
    await expect(sheet(page).getByTestId('customize-metrics-body')).toHaveAttribute('data-pending', '0');
  }

  test('rename: x and Esc do nothing while the name is being saved', async ({ page }) => {
    const c = await newCoachWithClient(admin, 'BusyRename');
    try {
      await withMetric(page, c.email, c.clientId);
      await sheet(page).getByRole('button', { name: 'More for Leg mass' }).click();
      await page.getByRole('menuitem', { name: 'Rename…' }).click();
      const rename = sheet(page).getByRole('form', { name: 'Rename Leg mass' });
      await rename.getByLabel('Metric name').fill('Lean leg');
      const release = await holdActions(page);
      await rename.getByRole('button', { name: 'Save name' }).click();
      await expect(rename.getByRole('button', { name: 'Saving…' })).toBeVisible();
      await page.keyboard.press('Escape');
      await sheet(page).getByRole('button', { name: 'Close' }).click({ force: true }); // aria-disabled while busy: Playwright would wait it out
      await sleep(500);
      await expect(sheet(page)).toBeVisible();
      release();
      await expect(sheet(page).getByText('Renamed to Lean leg.')).toBeVisible({ timeout: 15_000 });
    } finally {
      await deleteCoach(admin, c);
    }
  });

  test('delete: Esc in the very moment "Deleting…" shows does not close the sheet', async ({ page }) => {
    const c = await newCoachWithClient(admin, 'BusyGap');
    try {
      await withMetric(page, c.email, c.clientId);
      await sheet(page).getByRole('button', { name: 'More for Leg mass' }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      const ask = sheet(page).getByRole('alertdialog');
      const release = await holdActions(page);
      await escWhenShown(page, 'Deleting…');
      await ask.getByRole('button', { name: 'Delete metric' }).click();
      await expect(page.locator('body')).toHaveAttribute('data-esc-pressed', '1');
      await sleep(500);
      await expect(ask.getByRole('button', { name: 'Deleting…' })).toBeVisible();
      release();
      await expect(sheet(page).getByText(/Leg mass deleted/)).toBeVisible({ timeout: 15_000 });
    } finally {
      await deleteCoach(admin, c);
    }
  });

  test('delete: x and Esc do nothing while the metric is being deleted', async ({ page }) => {
    const c = await newCoachWithClient(admin, 'BusyDelete');
    try {
      await withMetric(page, c.email, c.clientId);
      await sheet(page).getByRole('button', { name: 'More for Leg mass' }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      const ask = sheet(page).getByRole('alertdialog');
      const release = await holdActions(page);
      await ask.getByRole('button', { name: 'Delete metric' }).click();
      await expect(ask.getByRole('button', { name: 'Deleting…' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeVisible();
      await sheet(page).getByRole('button', { name: 'Close' }).click({ force: true }); // aria-disabled while busy: Playwright would wait it out
      await expect(sheet(page)).toBeVisible();
      await expect(ask.getByRole('button', { name: 'Deleting…' })).toBeVisible();
      release();
      await expect(sheet(page).getByText(/Leg mass deleted/)).toBeVisible({ timeout: 15_000 });
      await expect(sheet(page)).toBeVisible();
    } finally {
      await deleteCoach(admin, c);
    }
  });
});

test.describe('Invite window', () => {
  test.use({ viewport: { width: 1280, height: 860 } });
  const cleanup: Array<() => PromiseLike<unknown>> = [];
  test.afterEach(async () => {
    for (const f of cleanup.splice(0)) await f();
  });

  async function seedInvite(page: Page, first: string) {
    const tag = unique();
    const workspaceId = await demoWorkspace(admin);
    const owner = await admin.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'owner').single();
    const inv = await admin
      .from('client_invites')
      .insert({ workspace_id: workspaceId, email: `${first.toLowerCase()}-${tag}@example.com`, first_name: first, last_name: `Pull ${tag}`, token_hash: `pull-${tag}`, created_by: owner.data!.user_id })
      .select('id')
      .single();
    cleanup.push(() => admin.from('client_invites').delete().eq('workspace_id', workspaceId).like('last_name', `%${tag}`));
    await signInAsCoach(page);
    const filtered = settle(page);
    await showInvites(page);
    await filtered;
    const row = page.locator(`[data-invite-id="${inv.data!.id}"]`);
    await row.getByRole('button', { name: new RegExp(`^${first} Pull ${tag}, invite`) }).click();
    return { tag, dialog: page.getByRole('dialog') };
  }

  test('a name typed and then x closes with one x', async ({ page }) => {
    const { tag, dialog } = await seedInvite(page, 'Nia');
    await dialog.getByLabel('Name').fill(`Nia Maria Pull ${tag}`);
    await dialog.getByRole('button', { name: 'Close' }).click({ force: true }); // aria-disabled while busy: Playwright would wait it out
    await expect(dialog).toBeHidden({ timeout: 6000 });
  });

  test('while a resend runs, "Change plan" and "Cancel invite…" do nothing; after it, both work', async ({ page }) => {
    const { dialog } = await seedInvite(page, 'Rae');
    const changePlan = dialog.getByRole('button', { name: 'Change plan' });
    const cancelInvite = dialog.getByRole('button', { name: 'Cancel invite…' });
    const release = await holdActions(page);
    await dialog.getByRole('button', { name: 'Resend invite' }).click();
    await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeVisible();
    await expect(changePlan).toBeDisabled();
    await expect(cancelInvite).toBeDisabled();
    // Leaving the details would let the window close mid-send, and a fresh Resend send the email twice.
    await changePlan.click({ force: true });
    await cancelInvite.click({ force: true });
    await page.keyboard.press('Escape');
    await sleep(500);
    await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeVisible();
    release();
    await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeHidden({ timeout: 15_000 });
    await expect(cancelInvite).toBeEnabled();
    await changePlan.click();
    await expect(page.getByRole('dialog', { name: 'Change plan' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 6000 });
  });

  test('a name typed and then x, when the save fails: the window stays with the typed name and the error', async ({ page }) => {
    const { tag, dialog } = await seedInvite(page, 'Ola');
    await page.route('**/*', (route) =>
      route.request().method() === 'POST' && route.request().headers()['next-action'] ? route.abort() : route.continue(),
    );
    const typed = `Ola Maria Pull ${tag}`;
    await dialog.getByLabel('Name').fill(typed);
    await dialog.getByRole('button', { name: 'Close' }).click({ force: true });
    await sleep(1500);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Name')).toHaveValue(typed);
    await expect(dialog.getByRole('alert')).toBeVisible();
  });

  /** Sends a real invite from the window and waits for "Invite sent to …". */
  async function sendInvite(page: Page, first: string) {
    const tag = unique();
    const workspaceId = await demoWorkspace(admin);
    cleanup.push(() => admin.from('client_invites').delete().eq('workspace_id', workspaceId).like('last_name', `%${tag}`));
    await signInAsCoach(page);
    await page.getByRole('button', { name: 'Invite client', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Invite a client' });
    await form.getByLabel('First name').fill(first);
    await form.getByLabel('Last name').fill(`Sent ${tag}`);
    await form.getByLabel('Email').fill(`${first.toLowerCase()}-${tag}@example.com`);
    await form.getByRole('button', { name: 'Send invite' }).click();
    const sent = page.getByRole('dialog', { name: `Invite sent to ${first}` });
    await expect(sent.getByRole('button', { name: 'Done' })).toBeVisible({ timeout: 15_000 });
    return sent;
  }

  test('after "Invite sent", x closes the window', async ({ page }) => {
    const sent = await sendInvite(page, 'Xia');
    await sent.getByRole('button', { name: 'Close' }).click({ force: true });
    await expect(sent).toBeHidden({ timeout: 6000 });
  });

  test('after "Invite sent", Esc closes the window', async ({ page }) => {
    const sent = await sendInvite(page, 'Esme');
    await page.keyboard.press('Escape');
    await expect(sent).toBeHidden({ timeout: 6000 });
  });

  test('resend: Esc in the very moment "Sending…" shows does not close the window', async ({ page }) => {
    const { dialog } = await seedInvite(page, 'Rhea');
    const release = await holdActions(page);
    await escWhenShown(page, 'Sending…');
    await dialog.getByRole('button', { name: 'Resend invite' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-esc-pressed', '1');
    await sleep(500);
    await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeVisible();
    release();
    await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeHidden({ timeout: 15_000 });
    await expect(dialog).toBeVisible();
  });

  // The result shows before the list behind the window has been refreshed. The window must be done with the send by then.
  test('a new email: Esc in the very moment "Invite sent" shows closes the window, without "Discard changes?"', async ({ page }) => {
    const { tag, dialog } = await seedInvite(page, 'Mia');
    const newEmail = `mia-new-${tag}@example.com`;
    await dialog.getByLabel('Email').fill(newEmail);
    await escWhenShown(page, 'Invite sent');
    await dialog.getByRole('button', { name: `Save and resend to ${newEmail}` }).click();
    await expect(page.locator('body')).toHaveAttribute('data-esc-pressed', '1', { timeout: 20_000 });
    await expect(dialog).toBeHidden({ timeout: 6000 });
    await expect(page.getByRole('alertdialog')).toBeHidden();
    await expect(page.getByRole('button', { name: `Resend invite to ${newEmail}` })).toBeVisible({ timeout: 15_000 });
  });

  // The invite was made a moment ago, so the answer is "Already sent a moment ago", and nothing is emailed twice.
  test('resend: Esc in the very moment its result shows closes the window', async ({ page }) => {
    const { dialog } = await seedInvite(page, 'Ines');
    await escWhenShown(page, 'Already sent a moment ago');
    await dialog.getByRole('button', { name: 'Resend invite' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-esc-pressed', '1', { timeout: 20_000 });
    await expect(dialog).toBeHidden({ timeout: 6000 });
  });

  test('an invite that is not sent: Esc in the very moment the reason shows asks "Discard changes?"', async ({ page }) => {
    await signInAsCoach(page);
    await page.getByRole('button', { name: 'Invite client', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Invite a client' });
    await form.getByLabel('First name').fill('Demo');
    await form.getByLabel('Email').fill('client@demo.local');
    await escWhenShown(page, 'Already your client');
    await form.getByRole('button', { name: 'Send invite' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-esc-pressed', '1', { timeout: 20_000 });
    await expect(page.getByText('Discard changes?')).toBeVisible();
  });
});
