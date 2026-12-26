import { expect, test, type Page } from '@playwright/test';
import { aal2Client, auditActions, createUser, lit, seedCoach, signInAdmin, sql, tag, type Coach, type TestUser } from './helpers';

// "Needs attention" on the Billing log page and in the Delete coach window (admin_billing_list, billing-check).
// Razorpay is never asked: the local functions have no Razorpay key, so a check always ends as "didn't answer".

const sub = (coach: Coach) => `sub_${coach.workspaceId.replaceAll('-', '')}`;
const row = (page: Page, name: string) => page.getByTestId('billing-row').filter({ hasText: name });

/** A checkout from `days` days ago. 'created': the coach never approved it. */
function seedCheckout(coach: Coach, days: number, status: 'created' | 'charged') {
  sql(`insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, status, created_at)
    values (${lit(coach.workspaceId)}, ${lit(sub(coach))}, 'pro', 'month', 'usd', '${status}', now() - interval '${days} days')`);
}

/** A message about a payment, flagged for a person. */
const seedFlag = (coach: Coach, flag: string) => sql(`insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name, flag, processed_at)
  values (${lit(`evt_${sub(coach)}`)}, 'subscription.charged', jsonb_build_object('payload', jsonb_build_object(
    'subscription', jsonb_build_object('entity', jsonb_build_object('id', ${lit(sub(coach))})),
    'payment', jsonb_build_object('entity', jsonb_build_object('id', ${lit(`pay_${sub(coach)}`)})))),
    ${lit(coach.workspaceId)}, ${lit(coach.workspaceName)}, ${lit(flag)}, now()) returning id`).split('\n')[0]!;

/** The admin's last 6-digit code is over 10 minutes old. */
const ageCode = (admin: TestUser) => sql(`update public.admin_secure_sessions set code_at = now() - interval '11 minutes' where user_id = ${lit(admin.id)}`);

test('support and readonly admins get neither the page nor the list', async ({ page }) => {
  for (const role of ['support', 'readonly'] as const) {
    const user = await createUser({ role, enrolled: true });
    const client = await aal2Client(user);
    expect((await client.rpc('admin_billing_list')).error?.code).toBe('42501');
    expect((await client.functions.invoke('billing-check', { body: { subscriptionId: 'sub_any' } })).error).toBeTruthy();
  }
  const support = await createUser({ role: 'support', enrolled: true });
  await signInAdmin(page, support);
  await page.goto('/billing');
  await expect(page).not.toHaveURL(/\/billing/);
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toHaveCount(0);
});

test('a row shows its ids only when opened; marking it handled needs a note and is in Activity', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const coach = await seedCoach('Fay', 'Flag', `Flag Gym ${tag()}`);
  const event = seedFlag(coach, 'charge_after_cancel');
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  await page.goto('/billing');

  const item = row(page, coach.workspaceName);
  await expect(item).toContainText('Please look');
  await expect(item).toContainText('Razorpay told us it charged this coach after the plan was cancelled.');
  await expect(item.getByText(`pay_${sub(coach)}`, { exact: true })).toBeHidden();
  await item.locator('summary').click();
  await expect(item.getByText(`pay_${sub(coach)}`, { exact: true })).toBeVisible();
  await expect(item.getByText(sub(coach), { exact: true })).toBeVisible();
  await expect(item).toContainText('“Mark handled” doesn’t refund or cancel anything.');
  const copy = item.getByRole('button', { name: `Copy pay_${sub(coach)}` });
  await copy.click();
  await expect(copy).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`pay_${sub(coach)}`);
  await expect(copy).toHaveText('Copy');

  await item.getByRole('button', { name: 'Mark handled' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mark as handled?' });
  await dialog.getByLabel('What did you do?').fill('ok');
  await dialog.getByRole('button', { name: 'Mark handled' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Write at least 3 letters.');
  await dialog.getByLabel('What did you do?').fill('Wrote to ann@example.com');
  await dialog.getByRole('button', { name: 'Mark handled' }).click();
  await expect(dialog.getByRole('alert')).toContainText('No card or contact details.');
  expect(sql(`select handled_at is null from public.billing_events where id = ${lit(event)}`)).toBe('t');

  await dialog.getByLabel('What did you do?').fill('Refunded it in the dashboard');
  await dialog.getByRole('button', { name: 'Mark handled' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${coach.workspaceName}: marked as handled.` })).toBeVisible();
  await expect(row(page, coach.workspaceName)).toHaveCount(0);
  expect(sql(`select handled_note || '|' || (handled_by = ${lit(owner.id)})::text from public.billing_events where id = ${lit(event)}`)).toBe('Refunded it in the dashboard|true');
  expect(auditActions({ adminId: owner.id })).toEqual(['handle_billing_item']);
});

test('a row somebody else just handled says so and leaves the list', async ({ page }) => {
  const coach = await seedCoach('Two', 'Admins', `Two Admins ${tag()}`);
  const event = seedFlag(coach, 'refund_partial');
  const other = await createUser({ role: 'owner', enrolled: true });
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/billing');
  const item = row(page, coach.workspaceName);
  await item.locator('summary').click();
  await item.getByRole('button', { name: 'Mark handled' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mark as handled?' });
  await dialog.getByLabel('What did you do?').fill('Checked it');
  sql(`update public.billing_events set handled_at = now(), handled_by = ${lit(other.id)}, handled_note = 'the other admin' where id = ${lit(event)}`);
  await dialog.getByRole('button', { name: 'Mark handled' }).click();
  // The line is above the list: it has to come into sight by itself.
  await expect(page.getByRole('status').filter({ hasText: /^Someone already handled this\.$/ })).toBeInViewport({ ratio: 1 });
  await expect(row(page, coach.workspaceName)).toHaveCount(0);
  expect(sql(`select handled_note from public.billing_events where id = ${lit(event)}`)).toBe('the other admin');
});

test('both buttons ask for a new 6-digit code when the last one is over 10 minutes old', async ({ page }) => {
  const flagged = await seedCoach('Ola', 'Old', `Old Flag ${tag()}`);
  const event = seedFlag(flagged, 'charge_after_cancel');
  const blocked = await seedCoach('Ona', 'Old', `Old Check ${tag()}`);
  seedCheckout(blocked, 40, 'charged');
  sql(`update public.workspace_billing set status = 'lapsed', tier_code = 'free' where workspace_id = ${lit(blocked.workspaceId)}`);
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  await page.goto('/billing');
  ageCode(owner);

  const check = row(page, blocked.workspaceName);
  await check.locator('summary').click();
  await check.getByRole('button', { name: 'Check with Razorpay' }).click();
  await expect(check.getByLabel('6-digit code')).toBeVisible();

  const item = row(page, flagged.workspaceName);
  await item.locator('summary').click();
  await item.getByRole('button', { name: 'Mark handled' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mark as handled?' });
  await dialog.getByLabel('What did you do?').fill('Refunded it');
  await dialog.getByRole('button', { name: 'Mark handled' }).click();
  await expect(dialog.getByLabel('6-digit code')).toBeVisible();

  expect(sql(`select handled_at is null from public.billing_events where id = ${lit(event)}`)).toBe('t');
  expect(auditActions({ adminId: owner.id })).toEqual([]);
});

test('a check Razorpay doesn’t answer changes nothing and is in Activity', async ({ page }) => {
  const coach = await seedCoach('Cho', 'Check', `Check Gym ${tag()}`);
  seedCheckout(coach, 40, 'charged');
  sql(`update public.workspace_billing set status = 'lapsed', tier_code = 'free' where workspace_id = ${lit(coach.workspaceId)}`);
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  await page.goto('/billing');

  const item = row(page, coach.workspaceName);
  await expect(item).toContainText('May still charge');
  await item.locator('summary').click();
  await expect(item).toContainText('Only asks Razorpay. It doesn’t refund or cancel anything.');
  await item.getByRole('button', { name: 'Check with Razorpay' }).click();
  await expect(item.getByRole('alert')).toContainText('Couldn’t check: Razorpay didn’t answer. Nothing changed. Try again in a few minutes.');
  await expect(item).toContainText('May still charge');
  expect(auditActions({ adminId: owner.id })).toEqual(['check_billing_subscription']);
});

test('Delete coach: the window says why not, the button is off, and the database refuses too', async ({ page }) => {
  const t = tag();
  const charged = await seedCoach('Robin', `Lane${t}`, `Charged Gym ${t}`);
  seedCheckout(charged, 40, 'charged');
  sql(`update public.workspace_billing set status = 'lapsed', tier_code = 'free' where workspace_id = ${lit(charged.workspaceId)}`);
  const never = await seedCoach('Jamie', `Reed${t}`, `Never Gym ${t}`);
  seedCheckout(never, 0, 'created');
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);

  for (const [coach, why, kind] of [
    [charged, 'Razorpay may still charge this coach. Stop the payments first:', 'May still charge'],
    [never, 'They started to buy a plan and never finished. You can delete them once it has ended.', 'Never finished buying'],
  ] as const) {
    await page.goto('/coaches');
    await page.getByRole('row', { name: new RegExp(coach.lastName) }).getByRole('button', { name: 'Delete coach' }).click();
    const dialog = page.getByRole('dialog', { name: `Delete ${coach.workspaceName}?` });
    await expect(dialog.getByRole('alert')).toContainText(why);
    await expect(dialog.getByTestId('billing-row')).toContainText(kind);
    await expect(dialog.getByText(sub(coach), { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Delete coach' })).toBeDisabled();
    expect(() => sql(`select public.admin_delete_coach(${lit(owner.id)}, ${lit(coach.workspaceId)}, ${lit(coach.workspaceName)})`)).toThrow(/Razorpay may still charge/);
    expect(sql(`select count(*) from public.workspaces where id = ${lit(coach.workspaceId)}`)).toBe('1');
  }
});

test('Delete coach works for an hour after Razorpay, asked with the right key, didn’t know the subscription', async ({ page }) => {
  const t = tag();
  const coach = await seedCoach('Oak', `Line${t}`, `Unknown Gym ${t}`);
  seedCheckout(coach, 4, 'created');
  // What billing_check_save stores after a proven "not found".
  sql(`update public.billing_checkout_attempts set razorpay_plan_id = 'plan_e2e' where workspace_id = ${lit(coach.workspaceId)}`);
  const answer = (minutes: number) => sql(`insert into private.billing_subscription_checks as k (subscription_id, workspace_id, checked_at, answer, answered_at, right_account)
    values (${lit(sub(coach))}, ${lit(coach.workspaceId)}, now(), 'not_found', now() - interval '${minutes} minutes', true)
    on conflict (subscription_id) do update set answer = excluded.answer, answered_at = excluded.answered_at, right_account = excluded.right_account`);
  answer(61);
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  const open = async () => {
    await page.goto('/coaches');
    await page.getByRole('row', { name: new RegExp(coach.lastName) }).getByRole('button', { name: 'Delete coach' }).click();
    return page.getByRole('dialog', { name: `Delete ${coach.workspaceName}?` });
  };

  let dialog = await open();
  await expect(dialog.getByRole('alert')).toContainText('You can’t delete this coach');
  await expect(dialog.getByRole('button', { name: 'Delete coach' })).toBeDisabled();

  answer(1);
  dialog = await open();
  await expect(dialog.getByRole('status')).toContainText(/You can delete this coach until \d\d:\d\d\./);
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  // A check without an answer ends that hour, and the window says so.
  await dialog.getByRole('button', { name: 'Check with Razorpay' }).click();
  await expect(dialog.getByText('Couldn’t check. Nothing changed at Razorpay. Check again before you delete this coach.')).toBeVisible();
  await expect(dialog.getByText(/You can delete this coach until/)).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Delete coach' })).toBeDisabled();

  answer(1);
  dialog = await open();
  await dialog.getByLabel(`Type ${coach.workspaceName} to confirm`).fill(coach.workspaceName);
  await dialog.getByRole('button', { name: 'Delete coach' }).click();
  await expect(page.getByRole('status')).toContainText(`${coach.workspaceName} deleted`);
  expect(sql(`select count(*) from public.workspaces where id = ${lit(coach.workspaceId)}`)).toBe('0');
});
