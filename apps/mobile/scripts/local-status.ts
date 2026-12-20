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
