/* global Buffer, URL, process, console */
// The Release build's environment check (with-release-guards.js runs it from Xcode). Pure releaseEnvProblems() is
// unit tested (src/lib/release-env.test.ts). Run directly: `node plugins/release-env.js <project root>`.

/** The JWT role claim, or null when the value isn't a JWT. */
function jwtRole(key) {
  const part = String(key).split('.')[1];
  if (!part) return null;
  try {
    const role = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')).role;
    return typeof role === 'string' ? role : '';
  } catch {
    return null;
  }
}

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\]|.*\.local)$/i;

/** What is wrong with the env a Release build would bundle; empty when it is fine. */
function releaseEnvProblems(env) {
  const problems = [];
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  let parsed;
  try {
    parsed = url ? new URL(url) : null;
  } catch {
    parsed = null;
  }
  if (!parsed) problems.push('EXPO_PUBLIC_SUPABASE_URL is missing or not a URL.');
  else if (parsed.protocol !== 'https:') problems.push(`EXPO_PUBLIC_SUPABASE_URL must be https for a Release build (it is ${parsed.protocol}//${parsed.host}).`);
  else if (LOCAL_HOST.test(parsed.hostname)) problems.push(`EXPO_PUBLIC_SUPABASE_URL points at a local address (${parsed.hostname}).`);
  // The app prefers EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY and falls back to the legacy anon key (src/lib/supabase.ts).
  const name = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ? 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY' : 'EXPO_PUBLIC_SUPABASE_ANON_KEY';
  const key = env[name];
  if (!key) problems.push('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or the legacy EXPO_PUBLIC_SUPABASE_ANON_KEY) is missing.');
  else if (key.startsWith('sb_secret_')) problems.push(`${name} is a secret key: only the anon or publishable key may ship in the app.`);
  else if (!key.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') problems.push(`${name} is not the anon or publishable key.`);
  return problems;
}

module.exports = { releaseEnvProblems };

if (require.main === module) {
  const root = process.argv[2] || process.cwd();
  // The same .env files, in the same order, that Metro reads for a production bundle; the shell's own env wins.
  process.env.NODE_ENV = 'production';
  const expoEnv = require(require.resolve('@expo/env', { paths: [require.resolve('expo/package.json', { paths: [root] })] }));
  const { env: fromFiles } = expoEnv.get(root, { force: true, silent: true });
  const merged = { ...fromFiles };
  for (const k of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY']) if (process.env[k]) merged[k] = process.env[k];
  const problems = releaseEnvProblems(merged);
  if (problems.length) {
    for (const p of problems) console.error(`error: ${p} Run \`pnpm --filter mobile env:staging\` before archiving.`);
    process.exit(1);
  }
  console.log('Release env OK (https Supabase URL, public key).');
}
