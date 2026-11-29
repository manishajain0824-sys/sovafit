import { expect, test } from '@playwright/test';
import { createUser, signInAdmin, signInWithPassword, totpCode, userClient } from './helpers';

test('non-admin sees Not authorised', async ({ page }) => {
  const user = await createUser();
  await signInWithPassword(page, user);
  await expect(page).toHaveURL(/\/not-authorised$/);
  await expect(page.getByRole('heading', { name: 'Not authorised' })).toBeVisible();
  await expect(page.getByText('You have been signed out.')).toBeVisible();
  // Signed out: the admin pages send them back to sign in.
  await page.goto('/overview');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('password only lands on /mfa', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInWithPassword(page, owner);
  await expect(page).toHaveURL(/\/mfa$/);
  await expect(page.getByRole('heading', { name: 'Two-step sign-in' })).toBeVisible();
  // Skipping the code gets nothing: every admin page sends them back to /mfa.
  for (const path of ['/overview', '/coaches', '/clients', '/logs', '/audit', '/admins']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/mfa$/);
  }
});

test('first sign-in enrolls two-step then reaches Overview', async ({ page }) => {
  const owner = await createUser({ role: 'owner', firstName: 'Pat' });
  await signInWithPassword(page, owner);
  await expect(page).toHaveURL(/\/mfa$/);
  await expect(page.getByRole('heading', { name: 'Set up two-step sign-in' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const secret = (await page.getByTestId('totp-secret').textContent())?.replace(/\s+/g, '') ?? '';
  expect(secret).toMatch(/^[A-Z2-7]+$/);
  await page.getByLabel('6-digit code').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Signed in as Pat · 2-step on')).toBeVisible();
});

test('wrong two-step code is refused', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInWithPassword(page, owner);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByLabel('6-digit code').fill(totpCode(owner.secret!) === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert').filter({ hasText: "That code didn't work" })).toBeVisible();
  await expect(page).toHaveURL(/\/mfa$/);
});

test('readonly has no Admins menu', async ({ page }) => {
  const readonly = await createUser({ role: 'readonly', enrolled: true });
  await signInAdmin(page, readonly);
  const nav = page.getByRole('navigation', { name: 'Admin' });
  await expect(nav.getByText('ADMIN · READONLY')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Overview' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Admins' })).toHaveCount(0);
  // And the page itself is refused, but they stay signed in.
  await page.goto('/admins');
  await expect(page).toHaveURL(/\/not-authorised\?reason=role$/);
  await expect(page.getByText("Your admin role can't open that page.")).toBeVisible();
  await page.getByRole('link', { name: 'Back to Overview' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
});

test('owner sees the Admins menu and the STAGING tag', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  const nav = page.getByRole('navigation', { name: 'Admin' });
  await expect(nav.getByText('ADMIN · OWNER')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Admins' })).toBeVisible();
  // Local runs are not production.
  await expect(page.getByText('STAGING', { exact: true })).toBeVisible();
});

// Security review H1: codes sent straight to Supabase Auth (no lock-out there) must not open the admin site.
test('an aal2 session from a code checked outside the admin site opens no admin function', async () => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  const client = await userClient(owner.email);
  const factor = (await client.auth.mfa.listFactors()).data?.totp[0];
  const verified = await client.auth.mfa.challengeAndVerify({ factorId: factor!.id, code: totpCode(owner.secret!) });
  expect(verified.error).toBeNull();
  const { error } = await client.rpc('admin_list_admins');
  expect(error?.message).toBe('admin: sign in again');
});

test('five wrong codes lock two-step code entry for 15 minutes, even for the right code', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInWithPassword(page, owner);
  await expect(page).toHaveURL(/\/mfa$/);
  const wrong = () => (totpCode(owner.secret!) === '000000' ? '111111' : '000000');
  for (let i = 0; i < 5; i++) {
    await page.getByLabel('6-digit code').fill(wrong());
    await page.getByRole('button', { name: 'Verify' }).click();
    // The form clears the field when the server answers.
    await expect(page.getByLabel('6-digit code')).toHaveValue('');
  }
  await expect(page.getByRole('alert').filter({ hasText: 'Too many wrong codes' })).toBeVisible();
  await page.getByLabel('6-digit code').fill(totpCode(owner.secret!));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Too many wrong codes' })).toBeVisible();
  await expect(page).toHaveURL(/\/mfa$/);
});

test('/auth/denied does not sign anyone out on a GET (logout CSRF)', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  expect((await page.request.get('/auth/denied', { maxRedirects: 0 })).status()).toBe(405);
  await page.goto('/overview');
  await expect(page).toHaveURL(/\/overview$/);
});
