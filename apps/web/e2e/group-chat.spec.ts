import { expect, test } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// Coach group chats and broadcasts (~/sovafit-ops/plans/group-chat-stage1.md PR-2). Each test makes its own clients
// and group and removes them. A broadcast takes the coach's quota (1 a minute, 5 a day), so there is only one.
test.describe.configure({ mode: 'serial' });

const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 100000)}`;
const userIds: string[] = [];
const groupNames: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  const { data, error } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (error) throw error;
  workspaceId = data.id;
});

test.afterEach(async () => {
  // Every delete is tried; then the test fails with what could not be removed. A group or client left behind
  // would otherwise only show up later, as some other test's wrong list.
  const left: string[] = [];
  for (const name of groupNames.splice(0)) {
    const { error } = await admin.from('group_chats').delete().eq('workspace_id', workspaceId).eq('name', name);
    if (error) left.push(`group "${name}": ${error.message}`);
  }
  for (const id of userIds.splice(0)) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) left.push(`client ${id}: ${error.message}`);
  }
  expect(left, 'removing what the test made').toEqual([]);
});

async function makeClient(first: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email: `group-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: first, last_name: 'Grouper' },
  });
  if (error) throw error;
  userIds.push(data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: data.user.id, name: `${first} Grouper` };
}

test('create a group, post, read a reply, remove it, remove a member and archive', async ({ page }) => {
  const stamp = unique().slice(-6);
  const ann = await makeClient(`Ann${stamp}`);
  const ben = await makeClient(`Ben${stamp}`);
  const name = `Squad ${stamp}`;
  const renamed = `Crew ${stamp}`;
  groupNames.push(name, renamed);
  await signInAsCoach(page);
  await page.goto('/messages');

  await page.getByRole('button', { name: '+ New group' }).click();
  const create = page.getByRole('dialog', { name: 'New group' });
  await create.getByLabel('Group name').fill(name);
  await create.getByLabel(ann.name).check();
  await create.getByRole('button', { name: 'Create group' }).click();
  await expect(page).toHaveURL(/\/messages\/group\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const groupId = page.url().split('/').pop()!;
  const log = page.getByRole('log', { name: `Group chat ${name}` });

  await page.getByRole('textbox', { name: 'Message' }).fill('Welcome all');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(log.getByText('Welcome all')).toBeVisible();

  // The bubble shows at once; wait for the send to land, so the reply below really is the later message.
  await expect.poll(async () => (await admin.from('group_messages').select('id').eq('group_id', groupId)).data?.length).toBe(1);
  await expect(page.getByRole('link').filter({ hasText: name })).toContainText('Welcome all');

  const said = await admin.from('group_messages').insert({ group_id: groupId, workspace_id: workspaceId, sender_id: ann.id, body: 'Rude words' });
  expect(said.error).toBeNull();
  await expect(log.getByText('Rude words')).toBeVisible();
  await expect(log.getByText(ann.name)).toBeVisible();
  // The list beside the chat follows the group live, and the open group is not left marked unread.
  const row = page.getByRole('link').filter({ hasText: name });
  await expect(row).toContainText('Rude words');
  await expect(row).toHaveAttribute('data-unread', '0');
  await log.locator('[data-message]').filter({ hasText: 'Rude words' }).getByRole('button', { name: 'Remove message' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove message' }).click();
  await expect(log.getByText('Message removed')).toBeVisible();
  await expect(log.getByText('Rude words')).toHaveCount(0);

  await page.getByRole('button', { name: 'Manage' }).click();
  const manage = page.getByRole('dialog', { name: 'Manage group' });
  await manage.getByLabel('Group name').fill(renamed);
  await manage.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible();
  await manage.getByLabel(ben.name).check();
  await manage.getByRole('button', { name: 'Add to group' }).click();
  await expect(manage.getByRole('button', { name: `Remove ${ben.name}` })).toBeVisible();
  await manage.getByRole('button', { name: `Remove ${ann.name}` }).click();
  await manage.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(manage.getByRole('button', { name: `Remove ${ann.name}` })).toHaveCount(0);
  await manage.getByRole('button', { name: 'Archive group…' }).click();
  await manage.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('This group is archived')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
});

test('a reported message shows in the queue and can be kept', async ({ page }) => {
  const stamp = unique().slice(-6);
  const cat = await makeClient(`Cat${stamp}`);
  const name = `Reports ${stamp}`;
  groupNames.push(name);
  const group = await admin.from('group_chats').insert({ workspace_id: workspaceId, name }).select('id').single();
  if (group.error) throw group.error;
  const report = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.data.id, reporter_id: cat.id, target_body: `Spam ${stamp}`, reason: 'spam' });
  expect(report.error).toBeNull();
  await signInAsCoach(page);
  await page.goto('/messages');
  await page.getByRole('link', { name: /^Reports \(\d+\)$/ }).click();
  const card = page.getByTestId('chat-report').filter({ hasText: `Spam ${stamp}` });
  await card.getByRole('button', { name: 'Keep' }).click();
  await expect(card).toHaveCount(0);
});

test('a broadcast reaches only the picked client, as a normal message in their chat', async ({ page }) => {
  const stamp = unique().slice(-6);
  const dee = await makeClient(`Dee${stamp}`);
  await signInAsCoach(page);
  await page.goto('/messages');
  await page.getByRole('button', { name: 'Broadcast', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Broadcast' });
  await dialog.getByLabel('Pick clients').check();
  await dialog.getByLabel(dee.name).check();
  await dialog.getByLabel('Message').fill(`Gym closed ${stamp}`);
  await dialog.getByRole('button', { name: 'Review' }).click();
  await dialog.getByRole('button', { name: 'Send to 1 client' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Sent to 1 client.');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await page.goto(`/messages/${dee.id}`);
  await expect(page.getByRole('log').getByText(`Gym closed ${stamp}`)).toBeVisible();
});

test("an open chat's button at the top right is clear of the bell on desktop", async ({ page }) => {
  const cleo = await makeClient(`Cleo${unique().slice(-6)}`);
  const name = `Bell ${unique().slice(-6)}`;
  groupNames.push(name);
  const group = await admin.from('group_chats').insert({ workspace_id: workspaceId, name }).select('id').single();
  if (group.error) throw group.error;
  await signInAsCoach(page);
  const bell = page.getByRole('button', { name: /^Notifications(, \d+ unread)?$/ });
  for (const width of [1200, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, last] of [
      [`/messages/${cleo.id}`, page.getByRole('link', { name: `${cleo.name}’s training calendar` })],
      [`/messages/group/${group.data.id}`, page.getByRole('button', { name: 'Manage', exact: true })],
    ] as const) {
      await page.goto(path);
      await expect(last).toBeVisible();
      await expect(bell).toHaveCount(1);
      const [l, b] = [(await last.boundingBox())!, (await bell.boundingBox())!];
      expect(l.x + l.width, `${path} at ${width}`).toBeLessThanOrEqual(b.x);
    }
  }
  await page.getByRole('button', { name: 'Manage', exact: true }).click({ timeout: 5_000 });
  await expect(page.getByRole('dialog')).toBeVisible();
});
