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
/** The separate staging project's URL once it exists; null until then (staging updates use production meanwhile). */
/** @type {string | null} */
const STAGING_SUPABASE_URL = null;

/** Names for the database a URL points at. Messages print only these, never the URL (it comes from the env). */
const DB_LABELS = { production: 'the production database', staging: 'the staging database', unknown: 'an unrecognised database' };

/**
 * Which database a bundled Supabase URL points at.
 * @param {string | undefined} url
 * @param {string | null} [stagingUrl]
 * @returns {'production' | 'staging' | 'unknown'}
 */
function classifyDatabase(url, stagingUrl = STAGING_SUPABASE_URL) {
  const u = String(url ?? '').replace(/\/+$/, '');
  if (u === PRODUCTION_SUPABASE_URL) return 'production';
  if (stagingUrl && u === stagingUrl) return 'staging';
  return 'unknown';
}

/**
 * Whether an update for `branch` may ship JS bundled against `url`: errors refuse it, warnings are printed.
 * @param {string} branch
 * @param {string | undefined} url
 * @param {string | null} [stagingUrl]
 * @returns {{ errors: string[], warnings: string[], database: 'production' | 'staging' | 'unknown' }}
 */
function updateTargetProblems(branch, url, stagingUrl = STAGING_SUPABASE_URL) {
  const errors = [];
  const warnings = [];
  const database = classifyDatabase(url, stagingUrl);
  const bundles = `this one bundles ${DB_LABELS[database]}`;
  if (branch === 'production') {
    if (database !== 'production') errors.push(`A production update must use the production database (${bundles}).`);
  } else if (branch === 'staging') {
    if (stagingUrl) {
      if (database === 'production') errors.push('A staging update must not use the production database; it would ship to staging phones pointed at production.');
      else if (database !== 'staging') errors.push(`A staging update must use the staging database (${bundles}).`);
    } else if (database === 'production') {
      warnings.push('THIS STAGING UPDATE USES THE PRODUCTION DATABASE (no separate staging project yet). Staging phones will read and write production data.');
    } else errors.push(`With no staging project yet, a staging update must use the production database like the builds (${bundles}).`);
  } else errors.push('Unknown update branch (use staging or production).');
  return { errors, warnings, database };
}

/**
 * Which database a Release (TestFlight / App Store) BUILD may bundle: the same rule as an update for that branch.
 * `target` is SOVAFIT_RELEASE_TARGET (default `production`, the Sovafit app every client installs; `staging` for
 * the EAS staging profile). Stops a release built after `env:staging` (or with a stray .env.local) from pointing
 * real clients at another database (docs/runbooks/environments.md).
 * @param {{ EXPO_PUBLIC_SUPABASE_URL?: string }} env
 * @param {string} [target]
 * @param {string | null} [stagingUrl]
 * @returns {{ errors: string[], warnings: string[] }}
 */
function releaseTargetProblems(env, target = 'production', stagingUrl = STAGING_SUPABASE_URL) {
  if (target !== 'production' && target !== 'staging') {
    return { errors: [`SOVAFIT_RELEASE_TARGET must be production or staging (it is ${target}).`], warnings: [] };
  }
  const { errors, warnings } = updateTargetProblems(target, env.EXPO_PUBLIC_SUPABASE_URL, stagingUrl);
  return { errors: errors.map((e) => e.replace(/update/g, 'build')), warnings: warnings.map((w) => w.replace(/UPDATE/g, 'BUILD')) };
}

module.exports = { releaseEnvProblems, updateTargetProblems, releaseTargetProblems, classifyDatabase, DB_LABELS, PRODUCTION_SUPABASE_URL, STAGING_SUPABASE_URL };

if (require.main === module) {
  const root = process.argv[2] || process.cwd();
  // The same .env files, in the same order, that Metro reads for a production bundle; the shell's own env wins.
  process.env.NODE_ENV = 'production';
  const expoEnv = require(require.resolve('@expo/env', { paths: [require.resolve('expo/package.json', { paths: [root] })] }));
  const { env: fromFiles } = expoEnv.get(root, { force: true, silent: true });
  const merged = { ...fromFiles };
  for (const k of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY']) if (process.env[k]) merged[k] = process.env[k];
  const problems = releaseEnvProblems(merged);
  // A build (not an update, which checks its branch below): its database must match SOVAFIT_RELEASE_TARGET.
  if (!process.argv.includes('--update-branch')) {
    const target = process.env.SOVAFIT_RELEASE_TARGET || 'production';
    const build = releaseTargetProblems(merged, target);
    for (const w of build.warnings) console.error(`WARNING: ${w}`);
    problems.push(...build.errors);
  }
  if (problems.length) {
    for (const p of problems) console.error(`error: ${p} Run \`pnpm --filter mobile env:production\` before archiving.`);
    process.exit(1);
  }
  console.log('Release env OK (https Supabase URL, public key).');
  // `--update-branch <name>`: also check the database matches the EAS Update branch (scripts/publish-update.sh).
  const at = process.argv.indexOf('--update-branch');
  if (at !== -1) {
    const branch = process.argv[at + 1] === 'production' ? 'production' : process.argv[at + 1] === 'staging' ? 'staging' : 'unknown';
    const { errors, warnings, database } = updateTargetProblems(branch, merged.EXPO_PUBLIC_SUPABASE_URL);
    for (const w of warnings) console.error(`WARNING: ${w}`);
    if (errors.length) {
      for (const e of errors) console.error(`error: ${e}`);
      process.exit(1);
    }
    console.log(`Update target OK (${branch} update -> ${DB_LABELS[database]}).`);
  }
}
