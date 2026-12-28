import { expect, test, type Page } from '@playwright/test';
import { WEB_URL, COACH_EMAIL, popUpStill, serviceClient, signInReady, signInThroughForm, submitSignIn, userIdByEmail } from './helpers';
import { shots, SIZES } from './sign-out-shots';
import { standInTurnstile } from './turnstile';

// Signing out never throws unsaved workout changes away without saying so, and leaves nothing of the coach on the device
// (src/lib/device-copies.ts; each button and each way the server ends a session is unit-tested in
// src/components/sign-out). Here: the real windows, the real sign-out and the real sign-in page behind it.
//
// SIGN_OUT_SHOTS=<dir> also saves pictures there (sign-out-shots.ts).

const LINE = "Some workout changes on this device aren't saved yet. Signing out removes them.";
const PASSWORD = 'demo-password-123';

/** What the workout page and a chat keep while something isn't saved or sent. */
async function leaveWork(page: Page, userId: string) {
  await page.evaluate((id) => {
    localStorage.setItem(`sovafit:workout-draft:${id}:w1`, JSON.stringify({ userId: id, savedAt: Date.now(), base: 'b', doc: { name: 'Legs' } }));
    sessionStorage.setItem(`ct-message-draft:${id}:c1`, 'See you Monday');
  }, userId);
}
const left = (page: Page, userId: string) =>
  page.evaluate((id) => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => k.includes(id)).map((k) => k.split(':')[k.startsWith('ct-') ? 0 : 1]).sort(), userId);

for (const [label, viewport] of Object.entries(SIZES)) {
  test.describe(label, () => {
    test.use({ viewport });

    test('Profile: says so when a workout is not saved; staying keeps it, signing out removes it', async ({ page }) => {
      const id = await userIdByEmail(COACH_EMAIL);
      // Its own session, not the one the run shares: this test signs it out.
      await signInThroughForm(page);
      await page.goto('/profile');
      const ask = page.getByRole('button', { name: 'Sign out', exact: true });
      const window = page.getByRole('dialog', { name: 'Sign out?' });
      await ask.click();
      await expect(window).toContainText("You'll need your email and password");
      await expect(window).not.toContainText('workout changes');
      await window.getByRole('button', { name: 'Stay signed in' }).click();

      await leaveWork(page, id);
      await ask.click();
      await expect(window).toContainText(LINE);
      if (label === 'phone') await shots(page, 'sign-out', window);
      await window.getByRole('button', { name: 'Stay signed in' }).click();
      await expect(window).toBeHidden();
      // The same line in "Sign out everywhere?". Not pressed here: it would end the run's shared session too
      // (coach-signin-security.spec presses it, with a coach of its own).
      await page.getByRole('button', { name: 'Sign out everywhere' }).click();
      const everywhere = page.getByRole('alertdialog', { name: 'Sign out everywhere?' });
      await expect(everywhere).toContainText(LINE);
      if (label === 'phone') await shots(page, 'sign-out-everywhere', everywhere);
      await popUpStill(everywhere);
      await everywhere.getByRole('button', { name: 'Cancel' }).click();
      await expect(everywhere).toBeHidden();
      expect(await left(page, id)).toEqual(['ct-message-draft', 'workout-draft']);

      // A browser that won't say what it keeps: signing out still works, and the line says "may".
      await page.evaluate(() => { Storage.prototype.key = () => { throw new Error('blocked'); }; });
      await ask.click();
      await expect(window).toContainText("Some workout changes on this device may not be saved yet. Signing out removes them.");
      if (label === 'phone') await shots(page, 'may-not-be-saved', window);
      await popUpStill(window);
      await window.getByRole('button', { name: 'Stay signed in' }).click();
      await page.reload();

      await ask.click();
      await popUpStill(window);
      // A double tap signs out once, like one tap.
      await window.getByRole('button', { name: 'Sign out', exact: true }).dblclick();
      await expect(page).toHaveURL(/\/sign-in$/);
      expect(await left(page, id)).toEqual([]);
    });

    test('two-step set-up: signs out at once, or asks first when a workout is not saved', async ({ browser }) => {
      // A coach of its own: the first sign-in stops at the two-step set-up.
      const admin = serviceClient();
      const email = `sign-out-${label}-${Date.now()}@example.test`;
      const user = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
      if (user.error) throw user.error;
      const id = user.data.user.id;
      const ws = await admin.from('workspaces').insert({ name: 'Sign out' }).select('id').single();
      if (ws.error) throw ws.error;
      const context = await browser.newContext({ viewport, baseURL: WEB_URL });
      const page = await context.newPage();
      const signIn = async () => {
        await standInTurnstile(page);
        await page.goto('/sign-in');
        await signInReady(page);
        await page.getByLabel('Email').fill(email);
        await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
        await submitSignIn(page);
        await expect(page).toHaveURL(/\/security\/setup/);
      };
      try {
        const m = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: id, role: 'owner' });
        if (m.error) throw m.error;
        const out = page.getByRole('button', { name: 'Sign out', exact: true });
        const window = page.getByRole('dialog', { name: 'Sign out?' });
        await signIn();
        await out.click();
        await expect(page).toHaveURL(/\/sign-in$/);

        await signIn();
        await leaveWork(page, id);
        await out.click();
        await expect(window).toContainText(LINE);
        if (label === 'phone') await shots(page, 'set-up', window);
        await window.getByRole('button', { name: 'Stay signed in' }).click();
        await expect(page).toHaveURL(/\/security\/setup/);
        expect(await left(page, id)).toEqual(['ct-message-draft', 'workout-draft']);
        await out.click();
        await popUpStill(window);
        await window.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(page).toHaveURL(/\/sign-in$/);
        expect(await left(page, id)).toEqual([]);

        // Ended from elsewhere (as "Sign out everywhere" or an admin's reset does it): nobody was asked here, so the
        // workout stays, marked for two days at most, and the message goes.
        await signIn();
        await leaveWork(page, id);
        const ended = await admin.from('coach_security').upsert({ user_id: id, epoch_at: new Date(Date.now() + 60_000).toISOString() }, { onConflict: 'user_id' });
        if (ended.error) throw ended.error;
        await page.goto('/security');
        await expect(page).toHaveURL(/\/sign-in\?error=signed-out$/);
        await expect.poll(() => left(page, id)).toEqual(['workout-draft']);
        const at = await page.evaluate((u) => (JSON.parse(localStorage.getItem(`sovafit:workout-draft:${u}:w1`)!) as { signedOutAt?: number }).signedOutAt, id);
        expect(Date.now() - (at ?? 0)).toBeLessThan(60_000);
      } finally {
        await context.close();
        await admin.from('workspaces').delete().eq('id', ws.data.id);
        await admin.auth.admin.deleteUser(id);
      }
    });
  });
}

test('not a coach: asks first when a workout is not saved', async ({ page }) => {
  const id = await userIdByEmail('client@demo.local');
  await standInTurnstile(page);
  await page.goto('/sign-in');
  await signInReady(page);
  await page.getByLabel('Email').fill('client@demo.local');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await submitSignIn(page);
  await expect(page).toHaveURL(/\/not-a-coach$/);
  await leaveWork(page, id);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  const window = page.getByRole('dialog', { name: 'Sign out?' });
  await expect(window).toContainText(LINE);
  await shots(page, 'not-a-coach', window);
  await popUpStill(window);
  await window.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(await left(page, id)).toEqual([]);
});

test('two open tabs: one signs out, the other can still sign out too; each clears its own messages', async ({ page }) => {
  const id = await userIdByEmail(COACH_EMAIL);
  await signInThroughForm(page);
  await page.goto('/profile');
  const second = await page.context().newPage();
  await second.goto('/profile');
  await leaveWork(page, id);
  await leaveWork(second, id);
  const signOut = async (p: Page) => {
    await p.getByRole('button', { name: 'Sign out', exact: true }).click();
    const window = p.getByRole('dialog', { name: 'Sign out?' });
    await popUpStill(window);
    await window.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(p).toHaveURL(/\/sign-in$/);
  };
  await signOut(page);
  expect(await left(page, id)).toEqual([]);
  // The workout is one copy for the whole browser; a message belongs to its tab.
  expect(await left(second, id)).toEqual(['ct-message-draft']);
  await signOut(second);
  expect(await left(second, id)).toEqual([]);
});

test('offline: the sign-out does not reach the server, so the coach is still signed in when back online', async ({ page }) => {
  const id = await userIdByEmail(COACH_EMAIL);
  await signInThroughForm(page);
  await page.goto('/profile');
  await leaveWork(page, id);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  const window = page.getByRole('dialog', { name: 'Sign out?' });
  await popUpStill(window);
  await page.context().setOffline(true);
  await window.getByRole('button', { name: 'Sign out', exact: true }).click({ noWaitAfter: true });
  await page.waitForTimeout(1000);
  await page.context().setOffline(false);
  await page.goto('/profile');
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  // They confirmed it, so the copies are gone although the sign-out failed (a known limit).
  expect(await left(page, id)).toEqual([]);
});
