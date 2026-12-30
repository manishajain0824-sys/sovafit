import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { expect, test, type Page, type Request } from '@playwright/test';
import { serviceClient, signInAsCoach, signInThroughForm, signOutFromProfile, vouchForSession } from './helpers';

// Coach messages (docs/superpowers/specs/2026-11-05-messages-design.md). The coach's unread badge is shared by every
// test here, so the file runs in order, and each test makes (and removes) its own client.
test.describe.configure({ mode: 'serial' });

const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 100000)}`;
const userIds: string[] = [];
let workspaceId: string;
let coachId: string;

// A 1 x 1 PNG; the browser turns it into WebP before upload.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.beforeAll(async () => {
  const { data: ws, error } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (error) throw error;
  workspaceId = ws.id;
  const { data: users, error: uErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (uErr) throw uErr;
  coachId = users.users.find((u) => u.email === 'coach@demo.local')!.id;
});

test.afterEach(async () => {
  // Deleting the user removes their conversation and messages with it.
  for (const id of userIds.splice(0)) await admin.auth.admin.deleteUser(id);
});

async function makeClient(first: string) {
  const email = `msg-${unique()}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: first, last_name: 'Texter' },
  });
  if (error) throw error;
  userIds.push(data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: data.user.id, email, name: `${first} Texter` };
}

async function conversationOf(clientId: string): Promise<string> {
  const up = await admin.from('conversations').upsert({ workspace_id: workspaceId, client_id: clientId }, { onConflict: 'workspace_id,client_id' }).select('id').single();
  if (up.error) throw up.error;
  return up.data.id;
}

/** A message from the client, inserted with the service role (the phone is not part of this test). */
async function clientSays(clientId: string, body: string) {
  const conversationId = await conversationOf(clientId);
  const { error } = await admin.from('messages').insert({ conversation_id: conversationId, workspace_id: workspaceId, sender_id: clientId, body });
  if (error) throw error;
  return conversationId;
}

/** A client of the API signed in as a real user (anon key + password), so RLS applies. */
async function signedInAs(email: string, password: string) {
  const out = execSync('supabase status -o env', { encoding: 'utf8' });
  const get = (name: string) => out.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm'))?.[1];
  const as = createClient<Database>(get('API_URL')!, get('ANON_KEY')!, { auth: { persistSession: false } });
  const signedIn = await as.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return as;
}

/** The client marks the conversation read, signed in as themselves. */
async function clientReads(email: string, conversationId: string) {
  const as = await signedInAs(email, 'client-password-123');
  const { error } = await as.rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (error) throw error;
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Messages/ });
async function unreadTotal(page: Page): Promise<number> {
  const label = (await nav(page).getAttribute('aria-label')) ?? '';
  return Number(/(\d+) unread/.exec(label)?.[1] ?? 0);
}
const inboxRow = (page: Page, name: string) => page.getByRole('list', { name: 'Conversations' }).getByRole('link', { name: new RegExp(`^${name}`) });

test('the coach sends text and a photo and both appear', async ({ page }) => {
  const client = await makeClient('Sendy');
  await signInAsCoach(page);
  await page.goto(`/messages/${client.id}`);
  await expect(page.getByRole('heading', { name: client.name })).toBeVisible();

  const box = page.getByLabel('Message', { exact: true });
  await box.fill('Great session today 💪');
  await box.press('Enter');
  const log = page.getByRole('log');
  await expect(log.getByText('Great session today 💪')).toBeVisible();
  await expect(log.getByText('Today', { exact: true })).toBeVisible();
  await expect(box).toHaveValue('');

  // Shift+Enter makes a new line instead of sending.
  await box.fill('line one');
  await box.press('Shift+Enter');
  await box.pressSequentially('line two');
  await expect(box).toHaveValue('line one\nline two');
  await box.fill('');

  await page.getByLabel('Choose photos').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('list', { name: 'Photos to send' }).getByRole('img', { name: 'Photo 1' })).toBeVisible();
  await box.fill('Form check');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const sent = log.locator('[data-message="sent"]').filter({ hasText: 'Form check' });
  await expect(sent).toBeVisible();
  const photo = sent.getByRole('img', { name: 'Photo 1' });
  await expect(photo).toBeVisible();
  // The private photo loads through its signed URL.
  await expect.poll(() => photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  // The bubble shows the full-size photo (not the thumbnail stretched), uncropped.
  await expect(photo).toHaveAttribute('src', /\/message-images\/[^?]+[0-9a-f]\.(webp|jpg)\?/);
  expect(await photo.getAttribute('src')).not.toMatch(/-thumb\.(webp|jpg)/);
  await expect(photo).toHaveCSS('object-fit', 'contain');

  const stored = await admin.from('messages').select('body, image_paths, sender_id').eq('body', 'Form check').single();
  expect(stored.error).toBeNull();
  expect(stored.data!.sender_id).toBe(coachId);
  expect(stored.data!.image_paths).toHaveLength(1);
  expect(stored.data!.image_paths[0]).toMatch(new RegExp(`^${workspaceId}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.(webp|jpg)$`));
});

test('a message from the client appears live, raises the badge, and opening the conversation clears it', async ({ page }) => {
  const client = await makeClient('Livia');
  await signInAsCoach(page);
  // iPad portrait: the empty pane stays beside the inbox (from 1000 px the first conversation opens by itself).
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto('/messages');
  await expect(page.getByText(/Pick a client on the left/)).toBeVisible();
  const before = await unreadTotal(page);

  const conversationId = await clientSays(client.id, 'Hi coach, quick question');
  await expect.poll(() => unreadTotal(page)).toBe(before + 1);
  const row = inboxRow(page, client.name);
  await expect(row).toContainText('Hi coach, quick question');
  await expect(row).toHaveAttribute('data-unread', '1');

  await row.click();
  await expect(page).toHaveURL(new RegExp(`/messages/${client.id}$`));
  await expect(page.getByRole('log').getByText('Hi coach, quick question')).toBeVisible();
  await expect.poll(() => unreadTotal(page)).toBe(before);
  await expect(inboxRow(page, client.name)).toHaveAttribute('data-unread', '0');

  // With the conversation open, a new message shows without a reload and does not count as unread.
  await admin.from('messages').insert({ conversation_id: conversationId, workspace_id: workspaceId, sender_id: client.id, body: 'Also: thanks!' });
  await expect(page.getByRole('log').getByText('Also: thanks!')).toBeVisible();
  await expect.poll(() => unreadTotal(page)).toBe(before);
});

test('"Seen" appears once the client has read the coach\'s message', async ({ page }) => {
  const client = await makeClient('Seena');
  await signInAsCoach(page);
  await page.goto(`/messages/${client.id}`);
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('Did you do your stretches?');
  await box.press('Enter');
  const bubble = page.getByRole('log').locator('[data-message="sent"]').filter({ hasText: 'Did you do your stretches?' });
  await expect(bubble).toBeVisible();
  await expect(bubble.getByText('Seen')).toHaveCount(0);

  const { data } = await admin.from('conversations').select('id').eq('client_id', client.id).single();
  await clientReads(client.email, data!.id);
  await expect(bubble.getByText('Seen')).toBeVisible();
});

test('the Message button in the client header, on every tab, opens that conversation', async ({ page }) => {
  const client = await makeClient('Deepa');
  await signInAsCoach(page);
  // The header is shared by every client tab.
  for (const tab of ['', '/training', '/metrics', '/documents', '/settings']) {
    await page.goto(`/clients/${client.id}${tab}`);
    // Once per page (the Training tab no longer has its own).
    const message = page.getByRole('link', { name: 'Message', exact: true });
    await expect(message).toHaveCount(1);
    await expect(message).toHaveAttribute('href', `/messages/${client.id}`);
  }
  await page.getByRole('link', { name: 'Message', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/messages/${client.id}$`));
  await expect(page.getByRole('heading', { name: client.name })).toBeVisible();
  // The thread's Calendar link goes back to the client's Training tab, where the calendar lives.
  await expect(page.getByRole('link', { name: `${client.name}’s training calendar` })).toHaveAttribute('href', `/clients/${client.id}/training`);
});

test('a message sent while Realtime was not delivering shows up when the window is focused again', async ({ page }) => {
  const client = await makeClient('Fokus');
  // Realtime never connects, as after a laptop sleeps: only the focus refetch can catch up.
  await page.routeWebSocket(/realtime/, () => {});
  await signInAsCoach(page);
  await page.goto(`/messages/${client.id}`);
  await expect(page.getByRole('heading', { name: client.name })).toBeVisible();

  await clientSays(client.id, 'Sent while you were away');
  await page.waitForTimeout(1500);
  await expect(page.getByText('Sent while you were away')).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('log').getByText('Sent while you were away')).toBeVisible();
});

test('a message that arrives while the tab is hidden waits, and shows on return with the right unread count', async ({ page }) => {
  const client = await makeClient('Hidda');
  await signInAsCoach(page);
  await page.setViewportSize({ width: 900, height: 900 });
  // The list is read again with an RSC request (not a link's prefetch). Other tests write to the same workspace, so one
  // can start at any moment while the tab is visible.
  const reading = new Set<Request>();
  let readAt = 0;
  page.on('request', (r) => {
    const h = r.headers();
    if (new URL(r.url()).pathname !== '/messages' || !h['rsc'] || h['next-router-prefetch']) return;
    reading.add(r);
    readAt = Date.now();
  });
  const done = (r: Request) => {
    if (reading.delete(r)) readAt = Date.now();
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  await page.goto('/messages');
  const row = inboxRow(page, client.name);
  await expect(row).toHaveAttribute('data-unread', '0');
  // The refresh of joining the live channel is over.
  await page.waitForTimeout(2500);
  const show = (state: 'hidden' | 'visible') =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
      if (s === 'visible') window.dispatchEvent(new Event('focus'));
    }, state);
  await show('hidden');
  // A read started just before could still be answered with the message sent next: let it finish.
  await expect.poll(() => reading.size === 0 && Date.now() - readAt > 500).toBe(true);
  await clientSays(client.id, 'Sent while you looked elsewhere');
  await page.waitForTimeout(2500);
  await expect(row).toHaveAttribute('data-unread', '0');
  await show('visible');
  await expect(row).toContainText('Sent while you looked elsewhere');
  await expect(row).toHaveAttribute('data-unread', '1');

  await row.click();
  await expect(page.getByRole('log').getByText('Sent while you looked elsewhere')).toBeVisible();
  await expect(row).toHaveAttribute('data-unread', '0');
});

test('a long message and a burst of emoji wrap inside the bubble', async ({ page }) => {
  const client = await makeClient('Wrapa');
  await signInAsCoach(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/messages/${client.id}`);
  const box = page.getByLabel('Message', { exact: true });
  await box.fill(`${'supercalifragilistic'.repeat(12)} ${'😀'.repeat(150)}`);
  await box.press('Enter');
  const bubble = page.getByRole('log').locator('[data-message]').first();
  await expect(bubble).toBeVisible();
  const log = page.getByRole('log');
  expect(await log.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const [b, l] = await Promise.all([bubble.boundingBox(), log.boundingBox()]);
  expect(b!.x + b!.width).toBeLessThanOrEqual(l!.x + l!.width);
});

test('a past client\'s Training tab shows their history read-only', async ({ page }) => {
  const client = await makeClient('Pasta');
  await clientSays(client.id, 'Thanks for everything, coach');
  const pc = await admin.from('past_clients').insert({
    workspace_id: workspaceId,
    user_id: client.id,
    email: client.email,
    first_name: 'Pasta',
    last_name: 'Texter',
    joined_at: new Date().toISOString(),
    removed_by: coachId,
  });
  if (pc.error) throw pc.error;
  const gone = await admin.from('workspace_members').delete().eq('workspace_id', workspaceId).eq('user_id', client.id);
  if (gone.error) throw gone.error;

  await signInAsCoach(page);
  await page.goto(`/clients/${client.id}/training`);
  await expect(page.getByRole('log').getByText('Thanks for everything, coach')).toBeVisible();
  await expect(page.getByText("you can read the history but can't send new messages")).toBeVisible();
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'React', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Message', exact: true })).toHaveCount(0);
  // Every tab's header links to that history instead.
  await page.goto(`/clients/${client.id}`);
  await page.getByRole('link', { name: 'Message history', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/training#message-history$`));
  await expect(page.getByRole('log').getByText('Thanks for everything, coach')).toBeVisible();

  // Not in the inbox.
  await page.goto('/messages');
  await expect(inboxRow(page, client.name)).toHaveCount(0);
  // The database refuses a new message too.
  const conv = await admin.from('conversations').select('id').eq('client_id', client.id).single();
  const as = await signedInAs('coach@demo.local', 'demo-password-123');
  // A two-step session, so it is the removed-client rule that refuses it.
  await vouchForSession(as);
  const blocked = await as.from('messages').insert({ conversation_id: conv.data!.id, body: 'hello?', workspace_id: workspaceId });
  expect(blocked.error).not.toBeNull();
});

test('from 1000 px wide, Messages opens the latest conversation when nothing is unread, and waits for a pick when something is', async ({ page }) => {
  const quiet = await makeClient('Opal');
  await signInAsCoach(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(`/messages/${quiet.id}`);
  const box = page.getByLabel('Message', { exact: true });
  // Its own text, so a copy of this test running alongside can't be counted.
  const latest = `Latest from me ${quiet.id.slice(0, 8)}`;
  await box.fill(latest);
  await box.press('Enter');
  await expect(page.getByRole('log').getByText(latest)).toBeVisible();
  // Saved, not only shown (the bubble appears before the server has it). Sending is a server round trip that takes
  // several seconds on a busy CI runner.
  await expect.poll(async () => (await admin.from('messages').select('id').eq('body', latest)).data?.length ?? 0, { timeout: 15_000 }).toBe(1);

  // Nothing unread: the latest conversation opens in place of the empty pane.
  await page.goto('/messages');
  await expect(page).toHaveURL(new RegExp(`/messages/${quiet.id}$`));

  // Something unread: the pane says how many are waiting and nothing opens by itself.
  const waiting = await makeClient('Wren');
  await clientSays(waiting.id, 'Are you there?');
  await page.goto('/messages');
  await expect(page.getByText('1 conversation with unread messages')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/messages$/);
});

test('an unsent message is kept per conversation and across a reload, sending clears it, and signing out removes it', async ({ page }) => {
  // Two full sign-ins through the form (Cloudflare check, two-step) and a sign-out: more than the default 30 s on CI.
  test.setTimeout(60_000);
  const a = await makeClient('Drafty');
  const b = await makeClient('Second');
  // Its own session (through the form), since this test signs out and the shared one must stay valid.
  await signInThroughForm(page);
  await page.goto(`/messages/${a.id}`);
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('Half a thought');
  // Switching conversations asks nothing and keeps each draft.
  await inboxRow(page, b.name).click();
  await expect(page).toHaveURL(new RegExp(`/messages/${b.id}$`));
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(box).toHaveValue('');
  await box.fill('For Second');
  await inboxRow(page, a.name).click();
  await expect(page).toHaveURL(new RegExp(`/messages/${a.id}$`));
  await expect(box).toHaveValue('Half a thought');
  await page.reload();
  await expect(box).toHaveValue('Half a thought');

  await box.press('Enter');
  await expect(page.getByRole('log').getByText('Half a thought')).toBeVisible();
  await expect(box).toHaveValue('');
  await page.reload();
  await expect(box).toHaveValue('');

  // Signing out removes the other conversation's draft too.
  await signOutFromProfile(page);
  await expect(page).toHaveURL(/\/sign-in/);
  await signInThroughForm(page);
  await page.goto(`/messages/${b.id}`);
  await expect(page.getByRole('heading', { name: b.name })).toBeVisible();
  await expect(box).toHaveValue('');
});

// ---------- Reactions, edit and delete in a private chat (chat actions PR 7; pictures desk/private-1, private-2, rare-2) ----------

const messageOf = (page: Page, text: string) => page.getByRole('log').locator('[data-message="sent"]').filter({ hasText: text });

async function coachSaid(conversationId: string, body: string, ageMinutes = 1) {
  const created = new Date(Date.now() - ageMinutes * 60_000).toISOString();
  const { error } = await admin.from('messages').insert({ conversation_id: conversationId, workspace_id: workspaceId, sender_id: coachId, body, created_at: created });
  if (error) throw error;
}

test('react to a client\'s message; its menu is Copy only, and their reaction shows live', async ({ page }) => {
  const client = await makeClient('Reacta');
  const conversationId = await clientSays(client.id, 'Leg day done');
  await signInAsCoach(page);
  await page.goto(`/messages/${client.id}`);
  const message = messageOf(page, 'Leg day done');
  await message.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([/Copy/]);
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused();
  await page.keyboard.press('Escape');

  await message.getByRole('button', { name: 'React', exact: true }).click();
  await page.getByRole('button', { name: 'React with fire' }).click();
  const pill = message.locator('[data-reaction-pill]');
  await expect(pill).toHaveText('🔥');
  await expect.poll(async () => (await admin.from('message_reactions').select('reaction, user_id').eq('conversation_id', conversationId)).data).toEqual([{ reaction: 'fire', user_id: coachId }]);

  // The client reacts from their phone.
  const { data: row } = await admin.from('messages').select('id').eq('conversation_id', conversationId).single();
  const as = await signedInAs(client.email, 'client-password-123');
  expect((await as.rpc('set_message_reaction', { p_message_id: row!.id, p_reaction: 'muscle' })).error).toBeNull();
  await expect(pill).toContainText('2');
  await pill.click();
  const who = page.getByRole('dialog', { name: '2 reactions' });
  await expect(who).toContainText(client.name);
  await who.getByRole('button', { name: /^You reacted/ }).click();
  await expect(pill).toHaveText('💪');
});

test('edit and delete your own message in a private chat; the inbox row says it was deleted', async ({ page }) => {
  const client = await makeClient('Edita');
  const conversationId = await conversationOf(client.id);
  await coachSaid(conversationId, 'An old one', 30);
  await coachSaid(conversationId, 'See you Friday', 2);
  await signInAsCoach(page);
  await page.goto(`/messages/${client.id}`);

  await messageOf(page, 'An old one').getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([/Copy/, /Delete message/]);
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused();
  await page.keyboard.press('Escape');

  await messageOf(page, 'See you Friday').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Message' }).fill('See you Friday, 6 sharp');
  await page.keyboard.press('Enter');
  const edited = messageOf(page, 'See you Friday, 6 sharp');
  await expect(edited).toContainText('Edited');

  await edited.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete message' }).click();
  const ask = page.getByRole('alertdialog', { name: 'Delete this message?' });
  await expect(ask).toContainText('It will be deleted for you and Edita.');
  await ask.getByRole('button', { name: 'Delete message' }).click();
  await expect(page.getByRole('log').getByText('You deleted this message')).toBeVisible();
  await expect(page.getByRole('log').getByText('6 sharp')).toHaveCount(0);
  await expect(inboxRow(page, client.name)).toContainText('You deleted this message');
  await expect(inboxRow(page, client.name)).not.toContainText('You: ');
});

test('a message the client deleted is not counted as unread and shows as deleted, with no buttons', async ({ page }) => {
  const client = await makeClient('Dela');
  const conversationId = await clientSays(client.id, 'Oops, wrong chat');
  await clientSays(client.id, 'Still here');
  await signInAsCoach(page);
  // The inbox, not the chat: opening the chat would read it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/messages');
  await expect(inboxRow(page, client.name)).toHaveAttribute('data-unread', '2');
  const { data: row } = await admin.from('messages').select('id').eq('conversation_id', conversationId).eq('body', 'Oops, wrong chat').single();
  const as = await signedInAs(client.email, 'client-password-123');
  expect((await as.rpc('delete_own_message', { p_message_id: row!.id })).error).toBeNull();
  await expect(inboxRow(page, client.name)).toHaveAttribute('data-unread', '1');

  await inboxRow(page, client.name).click();
  const gone = messageOf(page, 'This message was deleted');
  await expect(gone).toBeVisible();
  await expect(gone.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('log').getByText('Oops, wrong chat')).toHaveCount(0);
});
