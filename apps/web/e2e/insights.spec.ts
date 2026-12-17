import { expect, test, type Page } from '@playwright/test';
import { deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { serviceClient } from './helpers';

// I1 PR 6: the coach's Insights and alerts and the weekly check-in draft. Seeds one insight and two drafts the way the
// edge function does (upsert_client_insights / save_weekly_drafts with the rules switched on), then acts as the coach:
// reviews, monitors, dismisses and reopens the insight, edits and sends one draft, discards the other, and switches an
// I1 rule on the Automations page. Nothing reaches the client except the draft the coach sends.
const admin = serviceClient();
type Setup = Awaited<ReturnType<typeof newCoachWithClient>>;

const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const monday = (weeksAgo: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * weeksAgo);
  return d.toISOString().slice(0, 10);
};

async function seed(s: Setup) {
  for (const key of ['logging_dropped', 'checkin_draft']) {
    const r = await admin.from('automation_settings').insert({ workspace_id: s.workspaceId, key, enabled: true, params: {}, wording: {} });
    if (r.error) throw r.error;
  }
  const up = await admin.rpc('upsert_client_insights', {
    p_workspace_id: s.workspaceId,
    p_items: [
      {
        client_id: s.clientId,
        rule_key: 'logging_dropped',
        period_key: 'current',
        period_start: isoDay(-27),
        period_end: isoDay(-1),
        sufficiency: 'enough',
        severity: 6,
        title: 'Logging dropped',
        summary: 'Food logged on 1 of the last 7 days, after 6 of 7 in each of the 3 weeks before.',
        evidence: { lastWeekDays: 1, earlierWeekDays: [6, 6, 7] },
      },
    ],
  });
  if (up.error) throw up.error;
  const summary = { weekStart: monday(1), sessionsDone: 2, sessionsPlanned: 4, prs: 1, avgFeel: 4, daysLogged: 5, avgKcal: 2050, avgKcalTarget: 2300, avgProteinG: null, avgProteinTarget: 150, weightChangeKg: null, weighIns: 2, avgSleepHours: null, openInsights: 1 };
  const dr = await admin.rpc('save_weekly_drafts', {
    p_workspace_id: s.workspaceId,
    p_items: [
      { client_id: s.clientId, week_start: monday(1), summary, message: 'Hi Cleo, thanks for this week: 2 sessions done. How are you feeling about next week?' },
      { client_id: s.clientId, week_start: monday(2), summary: { ...summary, weekStart: monday(2) }, message: 'Hi Cleo, how did this week go for you?' },
    ],
  });
  if (dr.error) throw dr.error;
}

const messageCount = async (s: Setup) => {
  const r = await admin.from('messages').select('id', { count: 'exact', head: true }).eq('workspace_id', s.workspaceId);
  if (r.error) throw r.error;
  return r.count ?? 0;
};
const insightStatus = async (s: Setup) => {
  const r = await admin.from('client_insights').select('status').eq('workspace_id', s.workspaceId).single();
  if (r.error) throw r.error;
  return r.data.status;
};
const draftRow = async (s: Setup, week: string) => {
  const r = await admin.from('client_weekly_drafts').select('id, status, message').eq('workspace_id', s.workspaceId).eq('week_start', week).single();
  if (r.error) throw r.error;
  return r.data;
};
const detail = (page: Page) => page.getByTestId('insight-detail');

test('the coach reviews, monitors, dismisses and reopens an insight; each action is recorded', async ({ page }) => {
  const s = await newCoachWithClient(admin, 'Ins');
  try {
    await seed(s);
    await signInAs(page, s.email);
    // The bell shows the new kinds: one insight and two drafts.
    await expect(page.getByRole('button', { name: /^Notifications, 3 unread$/ })).toBeVisible();

    await page.goto('/insights');
    await expect(page.getByRole('heading', { level: 1, name: 'Insights and alerts' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Weekly check-in drafts' })).toBeVisible();
    const row = page.getByTestId('insight-row');
    await expect(row).toContainText(`${s.clientName}: Logging dropped`);
    // A category with nothing shows the empty state, All shows it again.
    await page.getByTestId('insight-filter-effort').click();
    await expect(page.getByTestId('insights-empty')).toBeVisible();
    await page.getByTestId('insight-filter-all').click();

    await row.click();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page).getByText('Days logged, last 7 days')).toBeVisible();
    await expect(detail(page).getByText('1 of 7', { exact: true })).toBeVisible();
    await expect(detail(page).getByText('Data: Enough')).toBeVisible();
    await expect(detail(page).getByText('This does not say why.')).toBeVisible();
    await expect(page.getByTestId('insight-status')).toHaveText('New');

    await detail(page).getByRole('button', { name: 'Mark reviewed' }).click();
    await expect(page.getByTestId('insight-status')).toHaveText('Reviewed');
    expect(await insightStatus(s)).toBe('reviewed');

    await detail(page).getByRole('button', { name: 'Monitor' }).click();
    await expect(page.getByTestId('insight-status')).toHaveText('Monitoring');

    await detail(page).getByLabel('Private note').fill('Check in Thursday');
    await detail(page).getByRole('button', { name: 'Add private note' }).click();
    await expect(detail(page).getByText('Note saved')).toBeVisible();
    const noted = await admin.from('client_insights').select('coach_note').eq('workspace_id', s.workspaceId).single();
    expect(noted.data?.coach_note).toBe('Check in Thursday');

    await detail(page).getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(page.getByTestId('insight-status')).toHaveText('Dismissed');
    expect(await insightStatus(s)).toBe('dismissed');
    await expect(detail(page).getByRole('button', { name: 'Reopen' })).toBeVisible();
    await detail(page).getByRole('button', { name: 'Reopen' }).click();
    await expect(page.getByTestId('insight-status')).toHaveText('Needs review');
    expect(await insightStatus(s)).toBe('needs_review');
    await expect(detail(page).getByRole('list', { name: 'What you did' })).toContainText('Marked reviewed');

    // The client's own Insights tab shows it too, and Home has the card.
    await page.goto(`/clients/${s.clientId}/insights`);
    await expect(page.getByTestId('insight-row')).toContainText('Logging dropped');
    await page.goto('/home');
    await expect(page.getByTestId('home-insights')).toContainText('Logging dropped');
  } finally {
    await deleteCoach(admin, s);
  }
});

test('the weekly draft: edit and Send reaches the client; Discard sends nothing', async ({ page }) => {
  const s = await newCoachWithClient(admin, 'Draft');
  try {
    await seed(s);
    await signInAs(page, s.email);
    await page.goto('/insights');
    const before = await messageCount(s);

    // Newest week first: edit it, save, then send.
    await page.getByTestId('draft-row').first().click();
    await expect(page.getByRole('heading', { level: 1, name: /^Weekly check-in: Cleo/ })).toBeVisible();
    await expect(page.getByText('Nothing is sent until you press Send.')).toBeVisible();
    await expect(page.getByTestId('draft-banner')).toContainText('Not sent to Cleo yet');
    await expect(page.getByTestId('draft-summary')).toContainText('2 of 4');
    await expect(page.getByTestId('draft-summary')).toContainText('Not enough data (2 weigh-ins)');
    await expect(page.getByTestId('draft-summary')).toContainText('Not logged');

    const box = page.getByLabel(/^Message to Cleo/);
    await box.fill('Hi Cleo, great week. Fancy a quick call?');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    expect((await draftRow(s, monday(1))).message).toBe('Hi Cleo, great week. Fancy a quick call?');
    expect((await draftRow(s, monday(1))).status).toBe('draft');
    expect(await messageCount(s)).toBe(before);

    await box.fill('Hi Cleo, great week. Fancy a quick call on Friday?');
    await page.getByRole('button', { name: 'Send to Cleo' }).click();
    await page.waitForURL(/\/insights$/);
    const sent = await draftRow(s, monday(1));
    expect(sent.status).toBe('sent');
    expect(await messageCount(s)).toBe(before + 1);
    const msg = await admin.from('messages').select('body').eq('workspace_id', s.workspaceId).order('created_at', { ascending: false }).limit(1).single();
    expect(msg.data?.body).toBe('Hi Cleo, great week. Fancy a quick call on Friday?');

    // The other draft: Discard asks first, then sends nothing.
    await page.getByTestId('draft-row').click();
    await page.getByRole('button', { name: 'Discard' }).click();
    expect((await draftRow(s, monday(2))).status).toBe('draft');
    await page.getByRole('button', { name: 'Yes, discard' }).click();
    await page.waitForURL(/\/insights$/);
    expect((await draftRow(s, monday(2))).status).toBe('discarded');
    expect(await messageCount(s)).toBe(before + 1);
    await expect(page.getByTestId('draft-row')).toHaveCount(0);
  } finally {
    await deleteCoach(admin, s);
  }
});

test('the I1 rules on Automations all start off and switch on', async ({ page }) => {
  const s = await newCoachWithClient(admin, 'Rules');
  try {
    await signInAs(page, s.email);
    await page.goto('/automations');
    const rules = page.getByTestId('insight-rules');
    await expect(rules.getByRole('switch')).toHaveCount(10);
    for (const sw of await rules.getByRole('switch').all()) await expect(sw).toHaveAttribute('aria-checked', 'false');
    await rules.getByTestId('switch-protein_under').click();
    await expect(rules.getByTestId('switch-protein_under')).toHaveAttribute('aria-checked', 'true');
    const row = await admin.from('automation_settings').select('enabled, params').eq('workspace_id', s.workspaceId).eq('key', 'protein_under').single();
    expect(row.data).toEqual({ enabled: true, params: { pct: 80, days: 4, client_card: false } });
    // A number out of bounds blocks Save.
    const card = rules.locator('[data-automation="protein_under"]');
    await card.getByLabel(/Under/).fill('99');
    await expect(card.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    // The two client cards start off too. The protein card changes only the client_card setting and keeps the rule's numbers.
    const cards = page.getByTestId('client-cards');
    await expect(cards.getByRole('switch')).toHaveCount(2);
    for (const sw of await cards.getByRole('switch').all()) await expect(sw).toHaveAttribute('aria-checked', 'false');
    await cards.getByTestId('switch-training_day').click();
    await expect(cards.getByTestId('switch-training_day')).toHaveAttribute('aria-checked', 'true');
    await cards.getByTestId('switch-protein_ideas').click();
    await expect(cards.getByTestId('switch-protein_ideas')).toHaveAttribute('aria-checked', 'true');
    const td = await admin.from('automation_settings').select('enabled').eq('workspace_id', s.workspaceId).eq('key', 'training_day').single();
    expect(td.data).toEqual({ enabled: true });
    const pu = await admin.from('automation_settings').select('enabled, params').eq('workspace_id', s.workspaceId).eq('key', 'protein_under').single();
    expect(pu.data).toEqual({ enabled: true, params: { pct: 80, days: 4, client_card: true } });
    // Saving the rule's numbers keeps the card on.
    await card.getByLabel(/Under/).fill('70');
    await card.getByRole('button', { name: 'Save changes' }).click();
    await expect(card.getByText('Saved')).toBeVisible();
    const kept = await admin.from('automation_settings').select('params').eq('workspace_id', s.workspaceId).eq('key', 'protein_under').single();
    expect(kept.data?.params).toEqual({ pct: 70, days: 4, client_card: true });
  } finally {
    await deleteCoach(admin, s);
  }
});
