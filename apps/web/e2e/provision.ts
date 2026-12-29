import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { MAILPIT_URL, WEB_URL } from './helpers';

// Local Supabase's mail catcher (Mailpit) HTTP API.
const MAILPIT = `${MAILPIT_URL}/api/v1`;

// scripts/ is an ES module package and the web app is CommonJS, so run the script's exported
// provisionCoach through tsx instead of importing it into the Playwright process.
/** A new coach as scripts/provision-coach.ts makes one: no password yet, and an invite email. */
export function provision(email: string): { userId: string; workspaceId: string } {
  const code = `
    import { createClient } from '@supabase/supabase-js';
    import { provisionCoach } from './provision-coach.ts';
    const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const r = await provisionCoach(admin, { email: process.argv[1], firstName: 'Fresh', lastName: 'Coach', workspaceName: 'Fresh Gym' });
    console.log('RESULT:' + JSON.stringify(r));
  `;
  const out = execFileSync('pnpm', ['--filter', '@caltracker/scripts', 'exec', 'tsx', '--input-type=module', '-e', code, email], {
    cwd: join(__dirname, '..', '..', '..'),
    encoding: 'utf8',
    env: { ...process.env, PUBLIC_SITE_URL: WEB_URL },
  });
  const line = out.split('\n').find((l) => l.startsWith('RESULT:'));
  if (!line) throw new Error(`provisionCoach gave no result:\n${out}`);
  return JSON.parse(line.slice('RESULT:'.length)) as { userId: string; workspaceId: string };
}

/** The /auth/confirm link in the newest email to this address. */
export async function emailLinkFor(email: string, subject?: string, timeout = 20_000): Promise<string> {
  const query = encodeURIComponent(`to:"${email}"`);
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const res = await fetch(`${MAILPIT}/search?query=${query}`);
        const body = (await res.json()) as { messages: { ID: string; Subject: string; To: { Address: string }[] }[] };
        // The search is fuzzy, so keep only messages sent to exactly this recipient.
        id = body.messages.find(
          (m) => m.To.some((t) => t.Address.toLowerCase() === email) && (!subject || m.Subject.includes(subject)),
        )?.ID;
        return id;
      },
      { timeout },
    )
    .toBeTruthy();
  const msg = (await (await fetch(`${MAILPIT}/message/${id}`)).json()) as { HTML: string };
  const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(msg.HTML)?.[1];
  if (!href) throw new Error('Email has no /auth/confirm link');
  return href.replaceAll('&amp;', '&');
}
