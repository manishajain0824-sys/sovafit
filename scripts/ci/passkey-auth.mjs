// CI only: swaps the running stack's sign-in server (Supabase Auth) for a newer one with passkeys switched on, so the
// passkey tests in apps/web/e2e/coach-signin-security.spec.ts can run (e2e.yml, "Passkey tests"). The pinned Supabase
// CLI ships an older Auth without passkeys, and rejects their settings in config.toml. Everything else stays as it was:
// same settings, network and database.
//
//   CI_SUPABASE_PROJECT_ID=<project id>  CI_SITE_URL=http://localhost:<web port>  node scripts/ci/passkey-auth.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL, pathToFileURL } from 'node:url';

// The version docs/runbooks/coach-signin-security.md was checked against; pinned to its exact content. From ghcr.io:
// public.ecr.aws answered anonymous CI pulls with "Data limit exceeded" (Dec 2026).
export const IMAGE =
  'ghcr.io/supabase/gotrue:v2.198.0@sha256:ba8c0c82c574756c835c696df2a2c698020cc408a42034013d3712e34de7964d';

/** The old server's settings with passkeys for this site on top. */
export function passkeyEnv(old, siteUrl) {
  const site = new URL(siteUrl);
  if (site.hostname !== 'localhost') throw new Error(`Passkeys are only for a local site, not ${site.hostname}`);
  const kept = old.filter((line) => !/^(PATH=|GOTRUE_PASSKEY_|GOTRUE_WEBAUTHN_)/.test(line));
  return [
    ...kept,
    'GOTRUE_PASSKEY_ENABLED=true',
    'GOTRUE_WEBAUTHN_RP_ID=localhost',
    'GOTRUE_WEBAUTHN_RP_DISPLAY_NAME=Sovafit',
    `GOTRUE_WEBAUTHN_RP_ORIGINS=${site.origin}`,
  ];
}

/** `docker run` arguments. Settings go by name only (their values travel in the environment, not on the command line). */
export function runArgs(name, old, env) {
  return [
    'run', '-d', '--name', name, '--network', old.HostConfig.NetworkMode, '--network-alias', 'auth',
    '--health-cmd', 'wget --no-verbose --tries=1 --spider http://127.0.0.1:9999/health',
    '--health-interval', '2s', '--health-timeout', '2s', '--health-retries', '5',
    ...Object.entries(old.Config.Labels ?? {}).flatMap(([k, v]) => ['--label', `${k}=${v}`]),
    ...env.flatMap((line) => ['-e', line.slice(0, line.indexOf('='))]),
    IMAGE, ...(old.Config.Cmd ?? []),
  ];
}

/** Calls `work` until it succeeds, at most `tries` times, waiting longer after each failure. The last error is thrown. */
export async function retry(work, { tries = 3, wait = sleep, waitMs = 5000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return work();
    } catch (error) {
      if (attempt >= tries) throw error;
      console.log(`Try ${attempt} of ${tries} failed, trying again.`);
      await wait(attempt * waitMs);
    }
  }
}

/** A log for the public CI output: any setting's value in it (long enough to matter) becomes ***. */
export function withoutValues(log, env) {
  const values = env.map((line) => line.slice(line.indexOf('=') + 1)).filter((v) => v.length >= 6);
  return values.sort((a, b) => b.length - a.length).reduce((text, value) => text.replaceAll(value, '***'), log);
}

async function main() {
  const project = process.env.CI_SUPABASE_PROJECT_ID;
  const siteUrl = process.env.CI_SITE_URL;
  if (!project || !siteUrl) throw new Error('Set CI_SUPABASE_PROJECT_ID and CI_SITE_URL');
  const name = `supabase_auth_${project}`;
  const docker = (args, options = {}) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options });

  // The registry sometimes refuses or times out; the old server is still running at this point.
  await retry(() => docker(['pull', '--quiet', IMAGE]));
  const [old] = JSON.parse(docker(['inspect', name]));
  const env = passkeyEnv(old.Config.Env, siteUrl);
  docker(['rm', '-f', name]);
  const values = Object.fromEntries(env.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  docker(runArgs(name, old, env), { env: { ...process.env, ...values } });

  for (let i = 0; i < 60; i++) {
    if (docker(['inspect', '-f', '{{.State.Health.Status}}', name]).trim() === 'healthy') {
      console.log('Sign-in server restarted with passkeys on.');
      return;
    }
    await sleep(1000);
  }
  const logs = spawnSync('docker', ['logs', '--tail', '40', name], { encoding: 'utf8' });
  console.error(withoutValues(`${logs.stdout ?? ''}${logs.stderr ?? ''}`, env));
  throw new Error(`${name} did not become healthy`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
