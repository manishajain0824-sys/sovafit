import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { auditActions, createUser, enrollTotp, lit, seedCoach, signInAdmin, sql, tag } from './helpers';

// Mockup SEC4: the coach page's "Two-step sign-in" panel and "Reset two-step sign-in" (owners, two-step sign-in).
const SHOTS = process.env.SIGNIN_SHOTS_DIR ?? '';

for (const viewport of [{ width: 1280, height: 860 }, { width: 820, height: 1180 }]) {
  test(`owner resets a coach's two-step sign-in; it is audited (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const t = tag();
    const coach = await seedCoach('Leo', `Brand${t}`, `Reset Gym ${t}`);
    // The coach set up the authenticator app, a passkey (approved row) and 10 recovery codes, and trusted a device.
    const secret = await enrollTotp(coach.email);
    expect(secret).toBeTruthy();
    const factor = sql(`select id from auth.mfa_factors where user_id = ${lit(coach.id)} and status = 'verified'`);
    sql(`insert into public.coach_security (user_id, totp_factor_id, codes_generated_at, last_signin_at, last_signin_method)
         values (${lit(coach.id)}, ${lit(factor)}, now(), now(), 'totp')`);
    sql(`insert into public.coach_passkeys (passkey_id, user_id, friendly_name) values (gen_random_uuid(), ${lit(coach.id)}, 'iPhone')`);
    sql(`insert into public.coach_recovery_codes (user_id, code_hash)
         select ${lit(coach.id)}, encode(extensions.digest(${lit(t)} || g::text, 'sha256'), 'hex') from generate_series(1, 10) g`);
    sql(`insert into public.coach_trusted_devices (user_id, label, device_epoch, expires_at) values (${lit(coach.id)}, 'Mac', 0, now() + interval '30 days')`);

    const owner = await createUser({ role: 'owner', enrolled: true });
    await signInAdmin(page, owner);
    await page.goto(`/coaches/${coach.id}`);
    const panel = page.getByRole('region', { name: 'Two-step sign-in' });
    await expect(panel).toContainText('1 · iPhone');
    await expect(panel).toContainText('On');
    await expect(panel).toContainText('10 left');
    await expect(panel).toContainText('authenticator code');
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `admin-${viewport.width}-sec4-panel.png`), fullPage: true });
    }

    await panel.getByRole('button', { name: 'Reset two-step sign-in' }).click();
    const dialog = page.getByRole('dialog', { name: `Reset two-step for Leo Brand${t}?` });
    await expect(dialog).toContainText('1 passkey');
    await expect(dialog).toContainText('Authenticator app');
    await expect(dialog).toContainText('Recovery codes');
    await expect(dialog).toContainText('Trusted devices (signs Leo out)');
    await expect(dialog).toContainText('This goes in the audit log.');
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `admin-${viewport.width}-sec4-confirm.png`) });
    await dialog.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByRole('status')).toContainText('Two-step sign-in reset');
    await expect(panel).toContainText('None');
    await expect(panel).toContainText('Off');
    await expect(panel).toContainText('Not set up');
    expect(sql(`select count(*) from auth.mfa_factors where user_id = ${lit(coach.id)}`)).toBe('0');
    expect(sql(`select count(*) from public.coach_recovery_codes where user_id = ${lit(coach.id)}`)).toBe('0');
    expect(sql(`select count(*) from public.coach_passkeys where user_id = ${lit(coach.id)}`)).toBe('0');
    expect(sql(`select device_epoch || ':' || (codes_generated_at is null) || ':' || (totp_factor_id is null) from public.coach_security where user_id = ${lit(coach.id)}`)).toBe('1:true:true');
    expect(auditActions({ targetId: coach.id })).toEqual(['reset_two_step']);

    const nav = page.getByRole('navigation', { name: 'Admin' });
    if (viewport.width < 1200) {
      // The tablet rail shows the tabs only; a tab's Home links to its pages.
      await nav.getByRole('link', { name: 'Health', exact: true }).click();
      await page.getByRole('main').getByRole('link', { name: 'Activity', exact: true }).click();
    } else {
      await nav.getByRole('link', { name: 'Activity' }).click();
    }

    await page.getByRole('navigation', { name: 'Activity type' }).getByRole('link', { name: 'Admin actions' }).click();
    await expect(page).toHaveURL(/\/audit$/);
    // This test's own row (its coach's unique name): the other viewport's run writes the same action at the same time,
    // so the newest "Reset" row may be theirs.
    const row = page.getByRole('row', { name: /Reset a coach’s two-step sign-in/ }).filter({ hasText: `Leo Brand${t}` });
    await expect(row).toHaveCount(1);
  });
}

test('support sees the panel but no reset button', async ({ page }) => {
  const t = tag();
  const coach = await seedCoach('Ana', `Reyes${t}`, `Support Gym ${t}`);
  const support = await createUser({ role: 'support', enrolled: true });
  await signInAdmin(page, support);
  await page.goto(`/coaches/${coach.id}`);
  const panel = page.getByRole('region', { name: 'Two-step sign-in' });
  await expect(panel).toContainText('Not set up');
  await expect(panel.getByRole('button', { name: 'Reset two-step sign-in' })).toHaveCount(0);
});
