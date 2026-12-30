import { createClient } from '@supabase/supabase-js';
import { expect, test, type Locator } from '@playwright/test';
import { COACH_EMAIL, serviceClient, signInAsCoach, userIdByEmail } from './helpers';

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
  const email = `group-${unique()}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: first, last_name: 'Grouper' },
  });
  if (error) throw error;
  userIds.push(data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: data.user.id, name: `${first} Grouper`, email };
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
  await log.locator('[data-message]').filter({ hasText: 'Rude words' }).getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Remove message' }).click();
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

// ---------- Reactions, edit, delete and the report card (chat actions PR 3; pictures desk/coach-1..3, rare-2, report-1) ----------

async function openGroup(page: import('@playwright/test').Page, name: string) {
  await signInAsCoach(page);
  await page.goto('/messages');
  await page.getByRole('link').filter({ hasText: name }).first().click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  return page.getByRole('log', { name: `Group chat ${name}` });
}

async function makeGroup(stamp: string, label: string) {
  const name = `${label} ${stamp}`;
  groupNames.push(name);
  const group = await admin.from('group_chats').insert({ workspace_id: workspaceId, name }).select('id').single();
  if (group.error) throw group.error;
  return { id: group.data.id, name };
}

/** A client can edit only in a group they are in, and only messages sent after they joined. */
async function joinGroup(groupId: string, userId: string) {
  const joined = await admin.from('group_chat_members').insert({ group_id: groupId, workspace_id: workspaceId, user_id: userId, joined_at: new Date(Date.now() - 3_600_000).toISOString() });
  expect(joined.error).toBeNull();
}

async function say(groupId: string, senderId: string, body: string, ageMinutes = 1) {
  const created = new Date(Date.now() - ageMinutes * 60_000).toISOString();
  const out = await admin.from('group_messages').insert({ group_id: groupId, workspace_id: workspaceId, sender_id: senderId, body, created_at: created }).select('id').single();
  if (out.error) throw out.error;
  return out.data.id;
}

const bubble = (log: import('@playwright/test').Locator, text: string) => log.locator('[data-message]').filter({ hasText: text });

test('react to a client message, change it, and take it off; the menu has Copy and Remove but no Report', async ({ page }) => {
  const stamp = unique().slice(-6);
  const ann = await makeClient(`Ann${stamp}`);
  const group = await makeGroup(stamp, 'Reacts');
  await say(group.id, ann.id, 'Leg day is Friday');
  const log = await openGroup(page, group.name);
  const message = bubble(log, 'Leg day is Friday');

  // Menu: Copy and Remove message for a client's message, nothing else.
  await message.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([/Copy/, /Remove message/]);
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused(); // the menu takes focus one frame after it opens
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // React with fire: a pill with a single emoji and no number.
  await message.getByRole('button', { name: 'React', exact: true }).click();
  await page.getByRole('button', { name: 'React with fire' }).click();
  const pill = message.locator('[data-reaction-pill]');
  await expect(pill).toHaveText('🔥');
  const coachId = await userIdByEmail(COACH_EMAIL);
  await expect.poll(async () => (await admin.from('group_message_reactions').select('reaction').eq('user_id', coachId)).data?.[0]?.reaction).toBe('fire');

  // Change it: one reaction per person, so the pill shows the new emoji only.
  await message.getByRole('button', { name: 'React', exact: true }).click();
  await page.getByRole('button', { name: 'React with muscle' }).click();
  await expect(pill).toHaveText('💪');

  // Someone else reacts live: the number appears from two people up.
  const added = await admin.from('group_message_reactions').insert({ message_id: (await admin.from('group_messages').select('id').eq('group_id', group.id).single()).data!.id, group_id: group.id, workspace_id: workspaceId, user_id: ann.id, reaction: 'muscle' });
  expect(added.error).toBeNull();
  await expect(pill).toHaveText('💪2');

  // Who reacted, and take mine off from my own row.
  await pill.click();
  const who = page.getByRole('dialog', { name: '2 reactions' });
  await expect(who).toContainText('Click to take it off');
  await who.getByRole('button', { name: /^You reacted/ }).click();
  await expect(pill).toHaveText('💪');
  // Taken off means set to null, never a deleted row.
  await expect.poll(async () => (await admin.from('group_message_reactions').select('reaction').eq('user_id', coachId)).data).toEqual([{ reaction: null }]);
});

test('edit your own message inside 15 minutes, with Enter to save and Esc to cancel; after 15 minutes there is no Edit', async ({ page }) => {
  const stamp = unique().slice(-6);
  const group = await makeGroup(stamp, 'Edits');
  const coachId = await userIdByEmail(COACH_EMAIL);
  await say(group.id, coachId, 'See you all Friday', 2);
  await say(group.id, coachId, 'An old one', 30);
  const log = await openGroup(page, group.name);

  await bubble(log, 'An old one').getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([/Copy/, /Delete message/]);
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused(); // the menu takes focus one frame after it opens
  await page.keyboard.press('Escape');

  const message = bubble(log, 'See you all Friday');
  await message.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([/Copy/, /Edit/, /Delete message/]);
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const box = page.getByRole('textbox', { name: 'Message' });
  await expect(page.getByText('Edit message')).toBeVisible();
  await expect(box).toHaveValue('See you all Friday');
  const save = page.getByRole('button', { name: 'Save' });
  await expect(save).toHaveAttribute('aria-disabled', 'true');

  // Esc cancels and the words are unchanged.
  await box.fill('Nope');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Edit message')).toHaveCount(0);
  await expect(box).toHaveValue(''); // the write box is back, empty
  await expect(message).toContainText('See you all Friday');

  await message.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Message' }).fill('See you all Friday, 6 sharp');
  await page.keyboard.press('Enter');
  await expect(message).toContainText('See you all Friday, 6 sharp');
  await expect(message).toContainText('Edited');
  await expect.poll(async () => (await admin.from('group_messages').select('body, edited_at').eq('group_id', group.id).eq('sender_id', coachId).order('created_at', { ascending: false }).limit(1).single()).data?.edited_at).not.toBeNull();
});

test('edit too late: the server says no and Save goes off with the 15-minute words', async ({ page }) => {
  const stamp = unique().slice(-6);
  const group = await makeGroup(stamp, 'Late');
  const coachId = await userIdByEmail(COACH_EMAIL);
  // Posted 14 minutes ago: the minute left is more than the test's own 30 seconds, so Edit is still offered however slowly the
  // page loads. The window is then closed on the server (below).
  const id = await say(group.id, coachId, 'Almost late', 14);
  const log = await openGroup(page, group.name);
  await bubble(log, 'Almost late').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Message' }).fill('Almost late, changed');
  // Age the row past the window on the server, so the answer wins over the page's own clock.
  const aged = await admin.from('group_messages').update({ created_at: new Date(Date.now() - 16 * 60_000).toISOString() }).eq('id', id);
  expect(aged.error).toBeNull();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: "The 15 minutes to edit are over, so this can't be saved." })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true');
  // The words stay in the box so they can still be copied.
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Almost late, changed');
});

test('delete your own message after asking, and a coach removing a client message', async ({ page }) => {
  const stamp = unique().slice(-6);
  const ann = await makeClient(`Del${stamp}`);
  const group = await makeGroup(stamp, 'Deletes');
  const coachId = await userIdByEmail(COACH_EMAIL);
  await say(group.id, coachId, 'Delete me', 40);
  await say(group.id, ann.id, 'Remove me');
  const log = await openGroup(page, group.name);

  await bubble(log, 'Delete me').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete message' }).click();
  const ask = page.getByRole('alertdialog', { name: 'Delete this message?' });
  await expect(ask).toContainText('It will be deleted for everyone in the group.');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(bubble(log, 'Delete me')).toBeVisible();

  await bubble(log, 'Delete me').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete message' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete message' }).click();
  await expect(log.getByText('You deleted this message')).toBeVisible();
  await expect(log.getByText('Delete me')).toHaveCount(0);
  // The list beside the chat says the same, without "You: " in front.
  await expect(page.getByRole('link').filter({ hasText: group.name })).toContainText('Remove me');

  // Coach's Remove keeps today's words and today's question.
  await bubble(log, 'Remove me').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Remove message' }).click();
  await page.getByRole('alertdialog', { name: 'Remove this message?' }).getByRole('button', { name: 'Remove message' }).click();
  await expect(log.getByText('Message removed')).toBeVisible();
  await expect(page.getByRole('link').filter({ hasText: group.name })).toContainText('Message removed');
});

test('a client who deleted a message shows as "This message was deleted", with no menu and no reactions', async ({ page }) => {
  const stamp = unique().slice(-6);
  const ann = await makeClient(`Gone${stamp}`);
  const group = await makeGroup(stamp, 'Gone');
  const id = await say(group.id, ann.id, 'Oops');
  const reacted = await admin.from('group_message_reactions').insert({ message_id: id, group_id: group.id, workspace_id: workspaceId, user_id: ann.id, reaction: 'fire' });
  expect(reacted.error).toBeNull();
  const log = await openGroup(page, group.name);
  await expect(log.locator('[data-reaction-pill]')).toHaveCount(1);
  const gone = await admin.from('group_messages').update({ deleted_at: new Date().toISOString(), deleted_by: ann.id, body: '' }).eq('id', id);
  expect(gone.error).toBeNull();
  await expect(log.getByText('This message was deleted')).toBeVisible();
  await expect(log.locator('[data-reaction-pill]')).toHaveCount(0);
  await expect(log.getByRole('button', { name: 'More actions' })).toHaveCount(0);
});

test('the report card of a message its sender deleted says so, keeps the words, and leaves out cleared words', async ({ page }) => {
  const stamp = unique().slice(-6);
  const cat = await makeClient(`Rep${stamp}`);
  const marco = await makeClient(`Marco${stamp}`);
  const group = await makeGroup(stamp, 'Card');
  const id = await say(group.id, marco.id, `Nobody wants you here ${stamp}`);
  const report = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.id, group_message_id: id, reporter_id: cat.id, target_author_id: marco.id, target_body: `Nobody wants you here ${stamp}`, reason: 'harassment' });
  expect(report.error).toBeNull();
  // A second report whose words and note were cleared 90 days after closing is never drawn as an empty box: here an open one without words.
  const empty = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.id, reporter_id: cat.id, target_author_id: marco.id, target_body: '', note: '', reason: 'spam' });
  expect(empty.error).toBeNull();
  const gone = await admin.from('group_messages').update({ deleted_at: new Date().toISOString(), deleted_by: marco.id, body: '' }).eq('id', id);
  expect(gone.error).toBeNull();
  await signInAsCoach(page);
  await page.goto('/messages/reports');
  const card = page.getByTestId('chat-report').filter({ hasText: `Nobody wants you here ${stamp}` });
  await expect(card).toContainText(`${marco.name} deleted this message.`);
  await expect(card).toContainText('The words stay in this report only, so you can still act on it.');
  await expect(card.getByRole('button', { name: 'Remove message' })).toHaveCount(0);
  const blank = page.getByTestId('chat-report').filter({ hasNotText: `Nobody wants you here ${stamp}` }).filter({ hasText: 'Spam' }).first();
  await expect(blank.locator('blockquote')).toHaveCount(0);
  await card.getByRole('button', { name: 'Mark as handled' }).click();
  await expect(card).toHaveCount(0);
});

test('a report of a message a coach already removed says so, and Mark as handled only closes it', async ({ page }) => {
  const stamp = unique().slice(-6);
  const cat = await makeClient(`Rem${stamp}`);
  const marco = await makeClient(`Marc${stamp}`);
  const group = await makeGroup(stamp, 'Removed');
  const coachId = await userIdByEmail(COACH_EMAIL);
  const words = `Off you go ${stamp}`;
  const id = await say(group.id, marco.id, words);
  const report = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.id, group_message_id: id, reporter_id: cat.id, target_author_id: marco.id, target_body: words, reason: 'harassment' }).select('id').single();
  expect(report.error).toBeNull();
  const gone = await admin.from('group_messages').update({ deleted_at: new Date(Date.now() - 60_000).toISOString(), deleted_by: coachId, body: '' }).eq('id', id).select('deleted_at').single();
  expect(gone.error).toBeNull();
  await signInAsCoach(page);
  await page.goto('/messages/reports');
  const card = page.getByTestId('chat-report').filter({ hasText: words });
  await expect(card).toContainText('This message was already removed.');
  await expect(card.getByRole('button', { name: 'Remove message' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Keep' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Mark as handled' }).click();
  await expect(card).toHaveCount(0);
  const after = await admin.from('group_messages').select('body, deleted_at, deleted_by').eq('id', id).single();
  expect(after.data).toEqual({ body: '', deleted_at: gone.data!.deleted_at, deleted_by: coachId });
});

test('a report of an edited message: the line shows the number, the earlier versions load on a tap, a coach-made report has no line', async ({ page }) => {
  const stamp = unique().slice(-6);
  const cat = await makeClient(`Rep${stamp}`);
  const marco = await makeClient(`Marco${stamp}`);
  const group = await makeGroup(stamp, 'Edits');
  await joinGroup(group.id, marco.id);
  const id = await say(group.id, marco.id, `First ${stamp}`);
  // Marco edits as himself: the earlier words are kept by the database function, not by anything the page can write.
  const phone = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await phone.auth.signInWithPassword({ email: marco.email, password: 'client-password-123' })).error).toBeNull();
  expect((await phone.rpc('edit_group_message', { p_message_id: id, p_body: `Second ${stamp}` })).error).toBeNull();
  const report = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.id, group_message_id: id, reporter_id: cat.id, target_author_id: marco.id, target_body: `Second ${stamp}`, reason: 'harassment' });
  expect(report.error).toBeNull();
  expect((await phone.rpc('edit_group_message', { p_message_id: id, p_body: `Third ${stamp}` })).error).toBeNull();
  await signInAsCoach(page);
  await page.goto('/messages/reports');
  const card = page.getByTestId('chat-report').filter({ hasText: `Second ${stamp}` });
  // No earlier words anywhere in the page before the tap, and today's words not in the card (the chat list beside it shows them, as always).
  await expect(page.locator('body')).not.toContainText(`First ${stamp}`);
  await expect(card).not.toContainText(`Third ${stamp}`);
  const line = card.getByRole('button', { name: 'Edited 2 times, also after the report' });
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(line).toBeFocused();
  const versions = card.getByTestId('report-version');
  await expect(versions).toHaveCount(3);
  await expect(versions.nth(0)).toContainText(/^Shown until .*First /);
  await expect(versions.nth(1)).toContainText('As reported');
  await expect(versions.nth(2)).toContainText(`In the chat now`);
  await expect(versions.nth(2)).toContainText(`Third ${stamp}`);
  await expect(card.getByRole('button', { name: 'Keep' })).toBeVisible();
  // A report made by a coach has no line (the database refuses to open it).
  const coachId = await userIdByEmail(COACH_EMAIL);
  const own = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.id, group_message_id: id, reporter_id: coachId, target_author_id: marco.id, target_body: `Coach report ${stamp}`, reason: 'spam' });
  expect(own.error).toBeNull();
  await page.reload();
  await expect(page.getByTestId('chat-report').filter({ hasText: `Coach report ${stamp}` })).toBeVisible();
  await expect(page.getByTestId('chat-report').filter({ hasText: `Coach report ${stamp}` }).getByTestId('report-earlier')).toHaveCount(0);
});

test('a photo reported, then given words: one edit counted, the words show as In the chat now, no "without words"', async ({ page }) => {
  const stamp = unique().slice(-6);
  const cat = await makeClient(`Rep${stamp}`);
  const marco = await makeClient(`Marco${stamp}`);
  const group = await makeGroup(stamp, 'Photo');
  await joinGroup(group.id, marco.id);
  const made = await admin.from('group_messages').insert({ group_id: group.id, workspace_id: workspaceId, sender_id: marco.id, body: '', image_paths: [`${workspaceId}/${group.id}/${marco.id}/${crypto.randomUUID()}.webp`] }).select('id').single();
  expect(made.error).toBeNull();
  const id = made.data!.id;
  const report = await admin.from('chat_reports').insert({ workspace_id: workspaceId, group_id: group.id, group_message_id: id, reporter_id: cat.id, target_author_id: marco.id, target_body: '', target_image_count: 1, reason: 'spam' });
  expect(report.error).toBeNull();
  const phone = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await phone.auth.signInWithPassword({ email: marco.email, password: 'client-password-123' })).error).toBeNull();
  expect((await phone.rpc('edit_group_message', { p_message_id: id, p_body: `Caption ${stamp}` })).error).toBeNull();
  await signInAsCoach(page);
  await page.goto('/messages/reports');
  const card = page.getByTestId('chat-report').filter({ has: page.getByText('1 photo') }).filter({ hasText: group.name });
  const line = card.getByRole('button', { name: 'Edited once, after the report' });
  await line.click();
  await expect(card.getByTestId('report-version')).toHaveCount(1);
  await expect(card.getByTestId('report-version').first()).toContainText(`In the chat now`);
  await expect(card.getByTestId('report-version').first()).toContainText(`Caption ${stamp}`);
});

test('who reacted with no reaction of your own: the list takes focus, Esc closes it and focus returns to the pill', async ({ page }) => {
  const stamp = unique().slice(-6);
  const ann = await makeClient(`Who${stamp}`);
  const group = await makeGroup(stamp, 'Who');
  const id = await say(group.id, ann.id, 'Reacted by someone else');
  const added = await admin.from('group_message_reactions').insert({ message_id: id, group_id: group.id, workspace_id: workspaceId, user_id: ann.id, reaction: 'fire' });
  expect(added.error).toBeNull();
  const log = await openGroup(page, group.name);
  const pill = bubble(log, 'Reacted by someone else').locator('[data-reaction-pill]');
  await pill.click();
  const who = page.getByRole('dialog', { name: '1 reaction' });
  await expect(who).toBeFocused();
  // Inside the chat: off the header, the write box and its own message.
  const at = async (l: Locator) => (await l.boundingBox())!;
  const [list, pane, message] = [await at(who), await at(log), await at(log.locator('[data-message-id]').filter({ hasText: 'Reacted by someone else' }))];
  expect(list.y).toBeGreaterThanOrEqual(pane.y - 1);
  expect(list.y + list.height).toBeLessThanOrEqual(pane.y + pane.height + 1);
  expect(list.y >= message.y + message.height || list.y + list.height <= message.y).toBe(true);
  // No row of mine, so there is no button to take a reaction off: Tab stays inside and Esc closes.
  await page.keyboard.press('Tab');
  await expect(who).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(who).toHaveCount(0);
  await expect(pill).toBeFocused();
});

test('editing keeps the photos you had chosen in the write box', async ({ page }) => {
  const stamp = unique().slice(-6);
  const group = await makeGroup(stamp, 'Keeps');
  const coachId = await userIdByEmail(COACH_EMAIL);
  await say(group.id, coachId, 'Edit while photos wait', 2);
  const log = await openGroup(page, group.name);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.getByLabel('Choose photos').setInputFiles({ name: 'rack.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeVisible();
  await bubble(log, 'Edit while photos wait').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  // The write box is out of sight and out of reach while editing.
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeHidden();
  await page.getByRole('button', { name: 'Cancel editing' }).click();
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeVisible();
  await expect(page.getByPlaceholder('Message the group')).toBeVisible();
});

test('after Cancel in Delete or Remove, focus goes back to the message\'s ···', async ({ page }) => {
  const stamp = unique().slice(-6);
  const ann = await makeClient(`Foc${stamp}`);
  const group = await makeGroup(stamp, 'Focus');
  const coachId = await userIdByEmail(COACH_EMAIL);
  await say(group.id, coachId, 'Mine to delete', 2);
  await say(group.id, ann.id, 'Theirs to remove');
  const log = await openGroup(page, group.name);
  for (const [text, item, dialog] of [['Mine to delete', 'Delete message', 'Delete this message?'], ['Theirs to remove', 'Remove message', 'Remove this message?']] as const) {
    const more = bubble(log, text).getByRole('button', { name: 'More actions' });
    await more.click();
    await page.getByRole('menuitem', { name: item }).click();
    await page.getByRole('alertdialog', { name: dialog }).getByRole('button', { name: 'Cancel' }).click();
    await expect(more).toBeFocused();
  }
});

test.describe('touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('an archived group says so at the foot of the chat, not behind the tab bar', async ({ page }) => {
    const stamp = unique().slice(-6);
    const group = await makeGroup(stamp, 'Closed');
    const archived = await admin.from('group_chats').update({ archived_at: new Date().toISOString() }).eq('id', group.id);
    expect(archived.error).toBeNull();
    await signInAsCoach(page);
    await page.goto(`/messages/group/${group.id}`);
    await expect(page.getByText('This group is archived, so you can read it but no one can post.')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-tab-bar]')).toBeHidden();
  });

  test('press and hold opens the menu, and letting go does not tap what opened under the finger', async ({ page }) => {
    const stamp = unique().slice(-6);
    const ann = await makeClient(`Hold${stamp}`);
    const group = await makeGroup(stamp, 'Hold');
    const id = await say(group.id, ann.id, 'Hold this one');
    await signInAsCoach(page);
    await page.goto(`/messages/group/${group.id}`);
    const words = page.getByRole('log').getByText('Hold this one');
    await expect(words).toBeVisible();
    const box = (await words.boundingBox())!;
    const finger = await page.context().newCDPSession(page);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    const remove = page.getByRole('menuitem', { name: 'Remove message' });
    await expect(remove).toBeVisible();
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(600); // past the click the browser sends after the release
    await expect(remove).toBeVisible();
    expect((await admin.from('group_message_reactions').select('user_id').eq('message_id', id)).data).toEqual([]);
    // The next tap is a real one.
    await page.getByRole('button', { name: 'React with fire' }).tap();
    await expect(bubble(page.getByRole('log'), 'Hold this one').locator('[data-reaction-pill]')).toBeVisible();
  });
});
