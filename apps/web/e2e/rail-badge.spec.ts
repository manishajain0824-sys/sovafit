import { expect, test } from '@playwright/test';
import { fillSignIn, serviceClient } from './helpers';

// The unread badge on the iPad rail's Messages item: at its widest ("99+") it still sits inside the item and the rail.
// Its own coach and workspace, so 100 unread messages don't touch the demo coach's inbox.
const admin = serviceClient();
const PASSWORD = 'rail-badge-password-123';
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { users: string[]; workspaces: string[] } = { users: [], workspaces: [] };

test.afterAll(async () => {
  for (const id of created.workspaces) await admin.from('workspaces').delete().eq('id', id);
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

async function newUser(firstName: string): Promise<{ id: string; email: string }> {
  const email = `rail-badge-${firstName.toLowerCase()}-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: firstName, last_name: 'Badge' } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  return { id: u.data.user.id, email };
}

test('a "99+" unread badge stays inside the rail item on an iPad', async ({ page }) => {
  const coach = await newUser('Coach');
  const client = await newUser('Client');
  const ws = await admin.from('workspaces').insert({ name: `Rail Badge Gym ${unique()}` }).select('id').single();
  if (ws.error) throw ws.error;
  created.workspaces.push(ws.data.id);
  const members = await admin.from('workspace_members').insert([
    { workspace_id: ws.data.id, user_id: coach.id, role: 'owner' },
    { workspace_id: ws.data.id, user_id: client.id, role: 'client' },
  ]);
  if (members.error) throw members.error;
  const convo = await admin.from('conversations').insert({ workspace_id: ws.data.id, client_id: client.id }).select('id').single();
  if (convo.error) throw convo.error;
  const sent = await admin.from('messages').insert(
    Array.from({ length: 100 }, (_, i) => ({ conversation_id: convo.data.id, workspace_id: ws.data.id, sender_id: client.id, body: `Message ${i + 1}` })),
  );
  if (sent.error) throw sent.error;

  await fillSignIn(page, coach.email, PASSWORD);
  await expect(page).toHaveURL(/\/home$/);
  for (const [width, height] of [[820, 1180], [1180, 820]] as const) {
    await page.setViewportSize({ width, height });
    const rail = page.locator('[data-coach-sidebar]');
    const item = rail.getByRole('link', { name: 'Messages, 100 unread' });
    const badge = item.locator('[data-nav-badge]');
    await expect(badge).toHaveText('99+');
    const i = (await item.boundingBox())!;
    const b = (await badge.boundingBox())!;
    const r = (await rail.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(i.x);
    expect(b.x + b.width).toBeLessThanOrEqual(i.x + i.width);
    expect(b.y).toBeGreaterThanOrEqual(i.y);
    expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width - 1);
  }
});
