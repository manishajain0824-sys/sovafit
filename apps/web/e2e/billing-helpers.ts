import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { serviceClient } from './helpers';

// For the specs of Settings › Subscription. Razorpay is never called: its window is a fake, and the local functions have no key.
const SWITCH_LOCK = join(tmpdir(), 'sovafit-e2e-billing-switch.lock');
export const WORDS_ID = 'e2e-test-words';

/** SQL as postgres in this checkout's local database (nobody else may write the renewal words). */
export function sql(statement: string): string {
  const project = /^project_id = "(.+)"$/m.exec(readFileSync(join(__dirname, '..', '..', '..', 'supabase', 'config.toml'), 'utf8'))?.[1];
  return execFileSync('docker', ['exec', '-i', `supabase_db_${project}`, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA', '-c', statement], { encoding: 'utf8' }).trim();
}

/** One spec at a time changes the billing switches: the same lock as billing-banner-tap.spec.ts and the others. */
export async function lockSwitches() {
  for (;;) {
    try {
      mkdirSync(SWITCH_LOCK);
      return;
    } catch {
      try {
        if (Date.now() - statSync(SWITCH_LOCK).mtimeMs > 5 * 60_000) rmSync(SWITCH_LOCK, { recursive: true, force: true });
      } catch {
        // Released meanwhile: try again.
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}
export const unlockSwitches = () => rmSync(SWITCH_LOCK, { recursive: true, force: true });

export async function setBuying(on: boolean, more: { billing_enforced?: boolean } = {}) {
  const { error } = await serviceClient().from('app_config').update({
    billing_enabled: on, billing_cancel_enabled: on, billing_checkout_enabled: on, billing_usd_checkout: on, ...more,
  }).eq('id', true);
  if (error) throw new Error(`app_config switch failed: ${error.message}`);
}

/** Made-up renewal words, for the local test database only. */
export const addWords = (sentence: string) =>
  sql(`insert into public.billing_consent_versions (id, sentence) values ('${WORDS_ID}', '${sentence.replaceAll("'", "''")}') on conflict (id) do nothing`);
/** Takes them out again: a trigger protects saved words, so it is off for this one statement. */
export const removeWords = () => sql(`
  alter table public.billing_consent_versions disable trigger billing_consent_versions_immutable;
  delete from public.billing_consent_versions where id = '${WORDS_ID}';
  alter table public.billing_consent_versions enable trigger billing_consent_versions_immutable;`);

/** Changes our server action's answer on its way back, so the page behaves as if Razorpay had answered. `first` runs before it. */
export async function answerActions(page: Page, answer: object, first?: () => Promise<void>) {
  await page.route('**/subscription*', async (route) => {
    if (route.request().method() !== 'POST' || !route.request().headers()['next-action']) return route.fallback();
    const response = await route.fetch();
    await first?.();
    const body = (await response.text()).replace(/\{"(?:ok|state)":[^{}]*\}/, JSON.stringify(answer));
    await route.fulfill({ response, body });
  });
}

/** Razorpay's script, as a fake that opens nothing. `window.paid()` is Razorpay saying the payment went through. */
export async function fakeRazorpay(page: Page) {
  await page.route('https://checkout.razorpay.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: `
    window.Razorpay = class {
      constructor(options) { window.checkoutOptions = options; window.paid = () => options.handler({}); }
      on() {}
      open() { window.dialogsWhenOpened = document.querySelectorAll('dialog[open]').length; }
    };` }));
}
