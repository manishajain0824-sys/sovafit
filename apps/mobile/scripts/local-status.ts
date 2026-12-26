// `supabase status -o env`, read the way local-supabase-env.sh reads it: the CLI exits non-zero when optional services
// (studio, imgproxy, …) are stopped but still prints every value, so the output is kept whatever the exit code.
// LOCAL USE ONLY (e2e-helper.ts). e2e-helper also needs SERVICE_ROLE_KEY, which the shell helper never prints, so it
// reads status here rather than through that helper.
import { spawnSync } from 'node:child_process';

/** The status output, or '' when the CLI is missing or prints nothing (stack down). */
// Expo's process.env typing is loose (any); cast to the real shape.
export function readLocalStatus(bin: string = (process.env.SUPABASE_BIN as string | undefined) ?? 'supabase'): string {
  const r = spawnSync(bin, ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return typeof r.stdout === 'string' ? r.stdout : '';
}

/** One NAME="value" line of that output. */
export function statusValue(env: string, name: string): string | undefined {
  return env.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm'))?.[1];
}

/** The public key for a signed-in client: ANON_KEY, else PUBLISHABLE_KEY (newer CLIs print no ANON_KEY). */
export function localPublicKey(get: (name: string) => string | undefined): string | undefined {
  return get('ANON_KEY') ?? get('PUBLISHABLE_KEY');
}

/**
 * The local mail catcher of the stack a run is on (confirmation and reset emails are read there). MAILPIT_URL when set,
 * else what the stack's own status names. Only the default stack (API on 54321) may fall back to the usual 54324: for
 * any other stack that address is another stack's mailbox, so it is an error instead of reading someone else's mail.
 */
export function localMailboxUrl(
  get: (name: string) => string | undefined,
  apiUrl: string,
  fromEnv: string | undefined,
): string {
  const named = fromEnv || get('MAILPIT_URL') || get('INBUCKET_URL');
  if (named) return named;
  if (new URL(apiUrl).port === '54321') return 'http://127.0.0.1:54324';
  throw new Error(`The local Supabase stack at ${apiUrl} names no mailbox (MAILPIT_URL); refusing to read another stack's mail.`);
}

/** Where `xcrun simctl push` sends: the run's own simulator when it named one, else whichever is booted. */
export function pushTarget(udid: string | undefined): string {
  if (!udid) return 'booted';
  if (!/^[0-9A-Fa-f-]{36}$/.test(udid)) throw new Error('E2E_SIM_UDID is not a simulator id.');
  return udid;
}
