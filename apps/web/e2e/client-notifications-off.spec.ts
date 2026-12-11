import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { expect, test } from '@playwright/test';
import { signInAsCoach } from './helpers';

// The "Notifications off" tag on the client page: shown while the client has no phone registered, gone once they have one.
// Set SHOTS_DIR to also save screenshots (768 px and desktop, Light and Dark).

function serviceClient(): SupabaseClient<Database> {
  let url = process.env.SUPABASE_URL;
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const out = execSync('supabase status -o env', { encoding: 'utf8' });
    const get = (name: string) => out.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm'))?.[1];
    url = get('API_URL');
    key = get('SERVICE_ROLE_KEY');
  }
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or run local Supabase.');
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

const admin = serviceClient();
const userIds: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  const { data, error } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (error) throw error;
  workspaceId = data.id;
});

test.afterAll(async () => {
  for (const id of userIds) await admin.auth.admin.deleteUser(id);
});

test('a client with no phone registered shows "Notifications off"; registering a phone removes it', async ({ page }) => {
  const email = `notif-${Date.now()}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Nora', last_name: 'Notify' },
  });
  if (error) throw error;
  userIds.push(data.user.id);
  const id = data.user.id;
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: id, role: 'client' });
  if (m.error) throw m.error;

  await signInAsCoach(page);
  const tag = page.getByTestId('notifications-off');
  const shots = process.env.SHOTS_DIR?.replace(/^~/, homedir());
  if (shots) mkdirSync(shots, { recursive: true });

  await page.goto(`/clients/${id}`);
  await expect(page.getByRole('heading', { name: 'Nora Notify' })).toBeVisible();
  await expect(tag).toHaveText('Notifications off');
  if (shots) {
    for (const [size, width, height] of [['768', 768, 1024], ['desktop', 1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await expect(tag).toBeVisible();
        await page.getByTestId('client-sticky').screenshot({ path: join(shots, `${size}-${theme}.png`) });
      }
    }
  }

  const d = await admin.from('push_devices').insert({ token: 'e'.repeat(64), user_id: id });
  if (d.error) throw d.error;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nora Notify' })).toBeVisible();
  await expect(tag).toHaveCount(0);
});
