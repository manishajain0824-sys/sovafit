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
  else if (parsed.protocol !== 'https:') problems.push('EXPO_PUBLIC_SUPABASE_URL must be https for a Release build.');
  else if (LOCAL_HOST.test(parsed.hostname)) problems.push('EXPO_PUBLIC_SUPABASE_URL points at a local address.');
  // The app prefers EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY and falls back to the legacy anon key (src/lib/supabase.ts).
  const name = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ? 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY' : 'EXPO_PUBLIC_SUPABASE_ANON_KEY';
  const key = env[name];
  if (!key) problems.push('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or the legacy EXPO_PUBLIC_SUPABASE_ANON_KEY) is missing.');
  else if (key.startsWith('sb_secret_')) problems.push(`${name} is a secret key: only the anon or publishable key may ship in the app.`);
  else if (!key.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') problems.push(`${name} is not the anon or publishable key.`);
  return problems;
}

// Over-the-air updates (scripts/publish-update.sh): each EAS Update branch ships to the phones of one backend.
/** The production Supabase project (TestFlight builds use it). */
const PRODUCTION_SUPABASE_URL = 'https://vfjnnofocxbpnhwpvkva.supabase.co';
/** The separate staging project (made-up data; docs/runbooks/environments.md): channel `staging` builds and updates. */
const STAGING_SUPABASE_URL = 'https://ebyatnchismchxdlgjnl.supabase.co';
/** Its publishable key. Public (it ships inside every staging build and update), so it is kept here. */
const STAGING_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_-U4DlDc7lj7VYHzFWjWU4g_eE-f7PbP';

/** Names for the database a URL points at. Messages print only these, never the URL (it comes from the env). */
const DB_LABELS = { production: 'the production database', staging: 'the staging database', unknown: 'an unrecognised database' };

/**
 * Which database a bundled Supabase URL points at.
 * @param {string | undefined} url
 * @returns {'production' | 'staging' | 'unknown'}
 */
function classifyDatabase(url) {
  const u = String(url ?? '').replace(/\/+$/, '');
  if (u === PRODUCTION_SUPABASE_URL) return 'production';
  if (u === STAGING_SUPABASE_URL) return 'staging';
  return 'unknown';
}

/**
 * Whether an update for `branch` may ship JS bundled against `url`: each branch uses exactly its own database.
 * @param {string} branch
 * @param {string | undefined} url
 * @returns {{ errors: string[], database: 'production' | 'staging' | 'unknown' }}
 */
function updateTargetProblems(branch, url) {
  const errors = [];
  const database = classifyDatabase(url);
  if (branch !== 'production' && branch !== 'staging') errors.push('Unknown update branch (use staging or production).');
  else if (database !== branch) errors.push(`A ${branch} update must use ${DB_LABELS[branch]} (this one bundles ${DB_LABELS[database]}).`);
  return { errors, database };
}

/**
 * Which database a Release BUILD may bundle: the same rule as an update for its target. The target is the update
 * channel written into the prebuilt Expo.plist (plugins/with-update-channel.js), so a build that asks for `staging`
 * updates also talks to the staging database. SOVAFIT_RELEASE_TARGET (eas.json) must agree when both are set; with
 * neither, `production`. Stops a release built after `env:staging` (or with a stray .env.local) from pointing real
 * clients at another database, and a staging build from using production data (docs/runbooks/environments.md).
 * @param {{ EXPO_PUBLIC_SUPABASE_URL?: string }} env
 * @param {string} [target] SOVAFIT_RELEASE_TARGET
 * @param {string | null} [channel] the build's update channel; null when unknown (updates off, not prebuilt)
 * @returns {{ errors: string[] }}
 */
function releaseTargetProblems(env, target, channel = null) {
  for (const [name, value] of [['SOVAFIT_RELEASE_TARGET', target], ['The update channel', channel]]) {
    if (value && value !== 'production' && value !== 'staging') return { errors: [`${name} must be production or staging (it is ${value}).`] };
  }
  if (target && channel && target !== channel) {
    return { errors: [`SOVAFIT_RELEASE_TARGET is ${target} but the build asks for ${channel} updates; they must match.`] };
  }
  const { errors } = updateTargetProblems(channel || target || 'production', env.EXPO_PUBLIC_SUPABASE_URL);
  return { errors: errors.map((e) => e.replace(/update/g, 'build')) };
}

/** The `expo-channel-name` an Expo.plist asks for, or null. */
function channelFromExpoPlist(xml) {
  const m = /<key>expo-channel-name<\/key>\s*<string>([^<]*)<\/string>/.exec(String(xml));
  return m ? m[1].trim() : null;
}

/** The prebuilt app's update channel (ios/<App>/Supporting/Expo.plist), or null. */
function builtChannel(root) {
  const fs = require('fs');
  const path = require('path');
  let dirs;
  try {
    dirs = fs.readdirSync(path.join(root, 'ios'));
  } catch {
    return null;
  }
  for (const d of dirs) {
    const plist = path.join(root, 'ios', d, 'Supporting', 'Expo.plist');
    if (fs.existsSync(plist)) return channelFromExpoPlist(fs.readFileSync(plist, 'utf8'));
  }
  return null;
}

module.exports = {
  releaseEnvProblems,
  updateTargetProblems,
  releaseTargetProblems,
  channelFromExpoPlist,
  classifyDatabase,
  DB_LABELS,
  PRODUCTION_SUPABASE_URL,
  STAGING_SUPABASE_URL,
  STAGING_SUPABASE_PUBLISHABLE_KEY,
};

if (require.main === module) {
  const root = process.argv[2] || process.cwd();
  // The same .env files, in the same order, that Metro reads for a production bundle; the shell's own env wins.
  process.env.NODE_ENV = 'production';
  const expoEnv = require(require.resolve('@expo/env', { paths: [require.resolve('expo/package.json', { paths: [root] })] }));
  const { env: fromFiles } = expoEnv.get(root, { force: true, silent: true });
  const merged = { ...fromFiles };
  for (const k of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY']) if (process.env[k]) merged[k] = process.env[k];
  const problems = releaseEnvProblems(merged);
  // A build (not an update, which checks its branch below): its database must match its update channel.
  if (!process.argv.includes('--update-branch')) {
    problems.push(...releaseTargetProblems(merged, process.env.SOVAFIT_RELEASE_TARGET, builtChannel(root)).errors);
  }
  if (problems.length) {
    for (const p of problems) console.error(`error: ${p} Run \`pnpm --filter mobile env:production\` (env:staging for a staging-channel build) first.`);
    process.exit(1);
  }
  console.log('Release env OK (https Supabase URL, public key).');
  // `--update-branch <name>`: also check the database matches the EAS Update branch (scripts/publish-update.sh).
  const at = process.argv.indexOf('--update-branch');
  if (at !== -1) {
    const branch = process.argv[at + 1] === 'production' ? 'production' : process.argv[at + 1] === 'staging' ? 'staging' : 'unknown';
    const { errors, database } = updateTargetProblems(branch, merged.EXPO_PUBLIC_SUPABASE_URL);
    if (errors.length) {
      for (const e of errors) console.error(`error: ${e}`);
      process.exit(1);
    }
    console.log(`Update target OK (${branch} update -> ${DB_LABELS[database]}).`);
  }
}
