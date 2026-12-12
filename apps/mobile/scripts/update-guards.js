/* global process, console */
// Last checks scripts/publish-update.sh runs before uploading an over-the-air update (docs/runbooks/ota-updates.md).
// Pure functions are unit tested (src/lib/update-guards.test.ts). CLI:
//   node scripts/update-guards.js fingerprint <branch> <fingerprint> [ios|android]   a live build's on that channel
//   node scripts/update-guards.js bundle <branch> <dist dir> [ios|android]           the JS talks only to that branch's database
// The platform defaults to ios (each platform has its own fingerprints in release/live-fingerprints.json).
const fs = require('fs');
const path = require('path');
const { PRODUCTION_SUPABASE_URL, STAGING_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY } = require('../plugins/release-env.js');

const BRANCHES = ['production', 'staging'];
const PLATFORMS = ['ios', 'android'];
const LIVE_FINGERPRINTS = path.join(__dirname, '..', 'release', 'live-fingerprints.json');

/**
 * Refuses an update whose runtime version (native fingerprint) no live build on that channel has: it would reach
 * nobody. `live` is release/live-fingerprints.json; each platform (ios, android) has its own list per channel.
 * @param {string} branch
 * @param {string} fingerprint
 * @param {{ ios?: Record<string, { fingerprint: string }[]>, android?: Record<string, { fingerprint: string }[]> }} live
 * @param {string} [platform] ios (default) or android
 * @returns {string[]}
 */
function fingerprintProblems(branch, fingerprint, live, platform = 'ios') {
  if (!PLATFORMS.includes(platform)) return ['Unknown platform (use ios or android).'];
  if (!BRANCHES.includes(branch)) return ['Unknown update branch (use staging or production).'];
  if (!/^[0-9a-f]{40}$/.test(String(fingerprint))) return ['Could not compute the fingerprint (expected 40 hex characters).'];
  const lists = /** @type {Record<string, Record<string, { fingerprint: string }[]> | undefined>} */ (live);
  const listed = (lists[platform]?.[branch] ?? []).map((b) => b.fingerprint);
  if (listed.includes(fingerprint)) return [];
  const which = platform === 'ios' ? branch : `${platform} ${branch}`;
  return [
    `No live ${which} build has fingerprint ${fingerprint} (listed: ${listed.join(', ') || 'none'}), so the update would reach nobody. ` +
      'Native code changed since the build: make a new build, or check out the commit it was built from. After a new ' +
      `build ships, add its fingerprint to release/live-fingerprints.json.`,
  ];
}

const SUPABASE_URL = /https:\/\/[a-z]{20}\.supabase\.co/g;

/**
 * Refuses an exported bundle that talks to the other branch's database: every Supabase URL in it must be that
 * branch's, a staging bundle must carry the staging key and no analytics key, and a production one must not carry
 * the staging key. `text` is the bundle read as latin1 (Hermes keeps string literals as plain bytes).
 * @param {string} branch
 * @param {string} text
 * @returns {string[]}
 */
function bundleProblems(branch, text) {
  if (!BRANCHES.includes(branch)) return ['Unknown update branch (use staging or production).'];
  const want = branch === 'production' ? PRODUCTION_SUPABASE_URL : STAGING_SUPABASE_URL;
  const urls = new Set(text.match(SUPABASE_URL) ?? []);
  const problems = [];
  if (!urls.has(want)) problems.push(`The exported ${branch} bundle does not contain the ${branch} Supabase URL.`);
  const others = [...urls].filter((u) => u !== want);
  if (others.length) {
    const which = others.includes(PRODUCTION_SUPABASE_URL) ? 'the production database' : others.includes(STAGING_SUPABASE_URL) ? 'the staging database' : 'an unrecognised database';
    problems.push(`The exported ${branch} bundle also points at ${which}.`);
  }
  const hasStagingKey = text.includes(STAGING_SUPABASE_PUBLISHABLE_KEY);
  if (branch === 'staging' && !hasStagingKey) problems.push('The exported staging bundle does not contain the staging publishable key.');
  if (branch === 'production' && hasStagingKey) problems.push('The exported production bundle contains the staging publishable key.');
  if (branch === 'staging' && /phc_[A-Za-z0-9]{20,}/.test(text)) problems.push('The exported staging bundle contains a PostHog key (staging has no analytics).');
  return problems;
}

/** The JS bundles `expo export` wrote for a platform (ios by default), read as latin1 and joined. */
function readBundles(dist, platform = 'ios') {
  if (!PLATFORMS.includes(platform)) throw new Error('Unknown platform (use ios or android).');
  const dir = path.join(dist, '_expo', 'static', 'js', platform);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(hbc|js)$/.test(f)) : [];
  if (!files.length) throw new Error(`No ${platform === 'ios' ? 'iOS' : 'Android'} bundle in ${dir}.`);
  return files.map((f) => fs.readFileSync(path.join(dir, f), 'latin1')).join('\n');
}

module.exports = { fingerprintProblems, bundleProblems, readBundles, LIVE_FINGERPRINTS, PLATFORMS };

if (require.main === module) {
  const [cmd, branch, arg, platform = 'ios'] = process.argv.slice(2);
  let problems;
  try {
    if (cmd === 'fingerprint') problems = fingerprintProblems(branch, arg, JSON.parse(fs.readFileSync(LIVE_FINGERPRINTS, 'utf8')), platform);
    else if (cmd === 'bundle') problems = bundleProblems(branch, readBundles(arg, platform));
    else problems = ['usage: update-guards.js fingerprint|bundle <branch> <fingerprint|dist dir> [ios|android]'];
  } catch (e) {
    problems = [e instanceof Error ? e.message : String(e)];
  }
  if (problems.length) {
    for (const p of problems) console.error(`error: ${p}`);
    process.exit(1);
  }
  console.log(cmd === 'fingerprint' ? `Fingerprint OK (a live ${platform} ${branch} build has it).` : `Bundle OK (${platform}, talks only to the ${branch} database).`);
}
