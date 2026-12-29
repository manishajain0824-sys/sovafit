import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { CURRENT_AGREEMENT_VERSIONS } from '@caltracker/shared';
import { expect, test, type Page } from '@playwright/test';
import { serviceClient, userIdByEmail } from './helpers';
import { emailLinkFor, provision } from './provision';
import { releaseSwitchLock, setJoinConsent, takeSwitchLock } from './switch-lock';

// Join consent on the website (app_config.join_consent_enabled): the sentence on /set-password and what it records, and
// the two links on the invite page. Coach self sign-up is in coach-signup.spec.ts.

test.describe.configure({ mode: 'serial' });
// eslint-disable-next-line no-empty-pattern -- Playwright needs the destructured fixtures argument before testInfo
test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(300_000);
  await takeSwitchLock();
});
test.afterAll(async () => {
  await setJoinConsent(false);
  releaseSwitchLock();
});

const PASSWORD = 'brand-new-password-1';
const SENTENCE = 'By setting your password you agree to the Terms and Privacy Policy.';
const admin = serviceClient();

const rows = async (userId: string) => {
  const { data, error } = await admin.from('user_agreements').select('kind, version, source').eq('user_id', userId).order('kind');
  if (error) throw error;
  return data;
};
const AGREED = (['privacy', 'terms'] as const).map((kind) => ({ kind, version: CURRENT_AGREEMENT_VERSIONS[kind], source: 'coach_invite' }));

async function openLink(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/set-password$/);
  await expect(page.getByRole('button', { name: 'Set password' })).toBeVisible();
}
async function resetLink(email: string): Promise<string> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
  if (error) throw error;
  return `/auth/confirm?token_hash=${data.properties.hashed_token}&type=recovery&next=/set-password`;
}
async function submit(page: Page, password: string, confirm = password) {
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(confirm);
  await page.getByRole('button', { name: 'Set password' }).click();
}
async function withCoach(run: (coach: { email: string; userId: string }) => Promise<void>) {
  const email = `consent-${randomUUID()}@example.test`;
  const { userId, workspaceId } = provision(email);
  try {
    await run({ email, userId });
  } finally {
    await admin.from('workspaces').delete().eq('id', workspaceId);
    await admin.auth.admin.deleteUser(userId);
  }
}

test('switch off: a new coach sees no sentence and nothing is recorded', async ({ page }) => {
  await setJoinConsent(false);
  await withCoach(async ({ email, userId }) => {
    await openLink(page, await emailLinkFor(email));
    await expect(page.getByText('you agree to')).toHaveCount(0);
    await submit(page, PASSWORD);
    await expect(page).toHaveURL(/\/security\/setup$/);
    expect(await rows(userId)).toEqual([]);
  });
});

test('switch on: a coach we made agrees by setting the password, before two-step, and is not asked again', async ({ page }) => {
  await setJoinConsent(true);
  await withCoach(async ({ email, userId }) => {
    // Making the account records nothing: only the coach can agree.
    expect(await rows(userId)).toEqual([]);
    await openLink(page, await emailLinkFor(email));
    const line = page.getByText(SENTENCE);
    await expect(line).toBeVisible();
    await expect(line.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    await expect(line.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');

    // Under the error and above the button; a refused password records nothing.
    await submit(page, PASSWORD, 'does-not-match-1');
    const error = page.getByText('The two passwords do not match.');
    await expect(error).toBeVisible();
    const top = async (l: typeof line) => (await l.boundingBox())!.y;
    expect(await top(error)).toBeLessThan(await top(line));
    expect(await top(line)).toBeLessThan(await top(page.getByRole('button', { name: 'Set password' })));
    expect(await rows(userId)).toEqual([]);

    await submit(page, PASSWORD);
    await expect(page).toHaveURL(/\/security\/setup$/);
    expect(await rows(userId)).toEqual(AGREED);

    // A later reset: already agreed, so no sentence and no new row.
    await openLink(page, await resetLink(email));
    await expect(page.getByText('you agree to')).toHaveCount(0);
    await submit(page, `${PASSWORD}-2`);
    await expect(page).toHaveURL(/\/security\/setup$/);
    expect(await rows(userId)).toEqual(AGREED);
  });
});

test('switch on: a coach with nothing recorded is asked at a password reset', async ({ page }) => {
  await setJoinConsent(true);
  await withCoach(async ({ email, userId }) => {
    await openLink(page, await resetLink(email));
    await expect(page.getByText(SENTENCE)).toBeVisible();
    await submit(page, PASSWORD);
    await expect(page).toHaveURL(/\/security\/setup$/);
    expect(await rows(userId)).toEqual(AGREED);
  });
});

test('switch on: a coach who already had a password agrees as an existing coach', async ({ page }) => {
  await setJoinConsent(false);
  await withCoach(async ({ email, userId }) => {
    await openLink(page, await emailLinkFor(email));
    await submit(page, PASSWORD);
    await expect(page).toHaveURL(/\/security\/setup$/);
    expect(await rows(userId)).toEqual([]);

    await setJoinConsent(true);
    await openLink(page, await resetLink(email));
    await expect(page.getByText(SENTENCE)).toBeVisible();
    await submit(page, `${PASSWORD}-2`);
    await expect(page).toHaveURL(/\/security\/setup$/);
    expect(await rows(userId)).toEqual(AGREED.map((r) => ({ ...r, source: 'existing_coach' })));
  });
});

test('the database names an unknown version the way coach sign-up expects, and saves none of the texts', async () => {
  const { data, error } = await admin.auth.admin.createUser({ email: `consent-version-${randomUUID()}@example.test`, email_confirm: true });
  if (error) throw error;
  try {
    const refused = await admin.rpc('record_agreements_for', {
      p_user_id: data.user.id,
      p_agreements: { terms: 'made-up', privacy: CURRENT_AGREEMENT_VERSIONS.privacy },
      p_source: 'coach_signup',
    });
    expect(refused.error?.hint).toBe('unknown_version');
    expect(await rows(data.user.id)).toEqual([]);
  } finally {
    await admin.auth.admin.deleteUser(data.user.id);
  }
});

test('switch on: a client who resets a password here is not asked and never recorded', async ({ page }) => {
  await setJoinConsent(true);
  const email = `consent-client-${randomUUID()}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: 'old-password-123', email_confirm: true });
  if (error) throw error;
  const userId = data.user.id;
  try {
    const { data: ws } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
    const joined = await admin.from('workspace_members').insert({ workspace_id: ws!.id, user_id: userId, role: 'client' });
    if (joined.error) throw joined.error;
    await openLink(page, await resetLink(email));
    await expect(page.getByText('you agree to')).toHaveCount(0);
    await submit(page, PASSWORD);
    await expect(page).toHaveURL(/\/not-a-coach$/);
    expect(await rows(userId)).toEqual([]);
  } finally {
    await admin.auth.admin.deleteUser(userId);
  }
});

test('the invite page has the two links only while the switch is on, and only on a working invite', async ({ page }) => {
  const { data: ws } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  const coachId = await userIdByEmail('coach@demo.local');
  const ids: string[] = [];
  const invite = async (expiresInDays: number) => {
    const token = randomBytes(32).toString('base64url');
    // One clock reading: two could differ by a millisecond, which puts the pair past the 14-day window.
    const now = Date.now();
    const { data, error } = await admin
      .from('client_invites')
      .insert({
        workspace_id: ws!.id,
        email: `consent-invitee-${randomUUID()}@example.com`,
        first_name: 'Invitee',
        last_name: 'Person',
        token_hash: createHash('sha256').update(token).digest('hex'),
        // An invite lasts at most 14 days.
        sent_at: new Date(now + (expiresInDays - 14) * 86_400_000).toISOString(),
        expires_at: new Date(now + expiresInDays * 86_400_000).toISOString(),
        created_by: coachId,
      })
      .select('id')
      .single();
    if (error) throw error;
    ids.push(data.id);
    return `/invite/${token}`;
  };
  const links = page.getByRole('link', { name: /^(Terms|Privacy Policy)$/ });
  try {
    const working = await invite(7);
    await setJoinConsent(false);
    await page.goto(working);
    await expect(page.getByRole('link', { name: 'Open in Sovafit' })).toBeVisible();
    await expect(links).toHaveCount(0);

    await setJoinConsent(true);
    await page.goto(working);
    await expect(links).toHaveText(['Terms', 'Privacy Policy']);
    await expect(page.getByText("Don't have it yet? Install Sovafit, then tap the link in your email again.")).toBeVisible();
    for (const link of await links.all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Both open for someone who isn't signed in.
    for (const path of ['/terms', '/privacy']) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    }

    await page.goto(await invite(-1));
    await expect(page.getByRole('heading', { name: 'Invite expired' })).toBeVisible();
    await expect(links).toHaveCount(0);
  } finally {
    await admin.from('client_invites').delete().in('id', ids);
  }
});
