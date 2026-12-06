import { expect, test } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// Schedule (/schedule, Home's Upcoming workouts › View schedule): every client's planned workouts for the next 7 days.
// Seeds its own uniquely named client in the demo workspace and only looks at its own rows.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { workouts: string[]; users: string[] } = { workouts: [], users: [] };
const MS_DAY = 86_400_000;
const dayOffset = (n: number) => new Intl.DateTimeFormat('en-CA').format(new Date(Date.now() + n * MS_DAY));

test.afterAll(async () => {
  if (created.workouts.length) await admin.from('workouts').delete().in('id', created.workouts);
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

test('lists the next 7 days by day, with each planned workout and its client', async ({ page }) => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  const last = `Sched${unique()}`;
  const u = await admin.auth.admin.createUser({
    email: `sched-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Cora', last_name: last },
  });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  for (const [name, day] of [['Knee strengthening', 1], ['Too far', 8]] as const) {
    const w = await admin.from('workouts').insert({ workspace_id: ws.data.id, client_id: u.data.user.id, scheduled_on: dayOffset(day), name }).select('id').single();
    if (w.error) throw w.error;
    created.workouts.push(w.data.id);
  }

  await signInAsCoach(page);
  await page.goto('/schedule');
  await expect(page.getByRole('heading', { level: 1, name: 'Schedule' })).toBeVisible();
  await expect(page.locator('[data-schedule-day]')).toHaveCount(7);
  const tomorrow = page.getByRole('region', { name: /^Tomorrow/ });
  await expect(tomorrow.getByRole('link', { name: new RegExp(`Cora ${last}`) })).toContainText('Knee strengthening');
  // Only 7 days: the workout 8 days out is not listed.
  await expect(page.getByText('Too far')).toHaveCount(0);
});
