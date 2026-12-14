#!/usr/bin/env node
/* global process, console, fetch, Buffer, setTimeout */
// Sovafit post-upload TestFlight release (docs/runbooks/ios-cloud-build.md). Idempotent; safe to re-run.
// Ported from the owner's local release.mjs; the iOS TestFlight workflow (.github/workflows/ios-testflight.yml) runs it.
// Usage: node scripts/testflight-release.mjs <buildNumber> "<what to test>" [--dry-run]
// Env (never printed):
//   ASC_API_KEY_PATH   path to the App Store Connect API .p8 key file
//   ASC_API_KEY_ID     its key ID
//   ASC_ISSUER_ID      the App Store Connect issuer ID
//   TESTFLIGHT_BETA_GROUP_ID  id of the external beta group "Client" in this team's App Store Connect (empty only for the very first build; see GROUP_ID below)
//   SUPABASE_ACCESS_TOKEN  Supabase Management API token for the production project (raises app_config.ios_latest_build)
// Steps: wait for processing -> export compliance -> What to Test -> add to external group "Client" ->
// Beta App Review -> raise app_config.ios_latest_build (never touches ios_min_build).
import crypto from 'node:crypto';
import fs from 'node:fs';

const BUNDLE = 'app.sovafit.client';
const SUPABASE_REF = 'vfjnnofocxbpnhwpvkva'; // production; hard-coded on purpose
const TIMEOUT_MS = 60 * 60 * 1000;
const POLL_MS = 30 * 1000;

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const [buildNum, whatsNew] = args.filter((a) => a !== '--dry-run');
if (!/^\d+$/.test(buildNum || '') || !whatsNew) {
  console.error('Usage: node scripts/testflight-release.mjs <buildNumber> "<what to test>" [--dry-run]');
  process.exit(1);
}
const need = (name) => {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing env ${name}`);
    process.exit(1);
  }
  return v;
};
const KID = need('ASC_API_KEY_ID');
const ISS = need('ASC_ISSUER_ID');
const KEY = fs.readFileSync(need('ASC_API_KEY_PATH'));
const SUPABASE_TOKEN = need('SUPABASE_ACCESS_TOKEN');
// The new team's external group "Client" (public link); never hard-code it. App Store Connect only lets you create an
// external group once a build exists, so the FIRST build runs with this empty: the script then stops after "What to
// Test" (steps 4-6 are skipped with a log line), and is re-run once the group exists and the secret is set.
const GROUP_ID = process.env.TESTFLIGHT_BETA_GROUP_ID || '';

const summary = [];
const log = (step, msg) => {
  console.log(`[${step}] ${msg}`);
  summary.push(`${step}: ${msg}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- ASC auth (ES256 JWT, fresh per request; key never printed) ----
function jwt() {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const h = b({ alg: 'ES256', kid: KID, typ: 'JWT' });
  const p = b({ iss: ISS, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  const s = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: KEY, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${h}.${p}.${s}`;
}
async function asc(method, path, body, { allow404 = false } = {}) {
  const url = path.startsWith('http') ? path : 'https://api.appstoreconnect.apple.com' + path;
  const r = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + jwt(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (allow404 && r.status === 404) return null;
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}
async function ascAll(path) {
  const out = [];
  let next = path;
  while (next) {
    const j = await asc('GET', next);
    out.push(...(j.data || []));
    next = j.links?.next;
  }
  return out;
}

// ---- Supabase via the Management API (same call the local sq.sh made) ----
async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + SUPABASE_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await r.text();
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    out = text;
  }
  if (!r.ok || !Array.isArray(out)) throw new Error(`Supabase (${r.status}): ` + JSON.stringify(out).slice(0, 300));
  return out;
}

async function main() {
  console.log(`Sovafit TestFlight release: build ${buildNum}${dry ? ' (DRY RUN — read only)' : ''}`);

  // 1. App + build
  const apps = await asc('GET', `/v1/apps?filter[bundleId]=${BUNDLE}`);
  const appId = apps.data?.[0]?.id;
  if (!appId) throw new Error(`App ${BUNDLE} not found`);
  const findBuild = async () =>
    (await asc('GET', `/v1/builds?filter[app]=${appId}&filter[version]=${buildNum}&limit=1`)).data?.[0];

  let build = await findBuild();
  const start = Date.now();
  while (!build || build.attributes.processingState !== 'VALID') {
    const state = build ? build.attributes.processingState : 'NOT_FOUND';
    if (['FAILED', 'INVALID'].includes(state)) throw new Error(`Build ${buildNum} processingState ${state}`);
    if (dry) {
      log('processing', `state ${state} — would poll until VALID (dry run stops here)`);
      // Still prove the Supabase token works (read only).
      const cur = (await sql('select ios_latest_build from app_config'))[0]?.ios_latest_build;
      log('app_config', `readable (ios_latest_build=${cur})`);
      return;
    }
    if (Date.now() - start > TIMEOUT_MS) throw new Error(`Timed out after 60 min; state ${state}`);
    console.log(`  waiting: ${state} (${Math.round((Date.now() - start) / 60000)} min elapsed)`);
    await sleep(POLL_MS);
    build = await findBuild();
  }
  const buildId = build.id;
  log('processing', `already done (VALID, build id ${buildId})`);

  // 2. Export compliance
  if (build.attributes.usesNonExemptEncryption == null) {
    if (dry) log('encryption', 'would set usesNonExemptEncryption=false');
    else {
      await asc('PATCH', `/v1/builds/${buildId}`, { data: { type: 'builds', id: buildId, attributes: { usesNonExemptEncryption: false } } });
      log('encryption', 'set usesNonExemptEncryption=false');
    }
  } else log('encryption', `already done (usesNonExemptEncryption=${build.attributes.usesNonExemptEncryption})`);

  // 3. What to Test (en-US)
  const locs = await ascAll(`/v1/builds/${buildId}/betaBuildLocalizations?limit=50`);
  const en = locs.find((l) => l.attributes.locale === 'en-US');
  if (en && en.attributes.whatsNew === whatsNew) log('whatsNew', 'already done (text matches)');
  else if (en) {
    if (dry) log('whatsNew', `would update en-US text (current: ${JSON.stringify(en.attributes.whatsNew)})`);
    else {
      await asc('PATCH', `/v1/betaBuildLocalizations/${en.id}`, { data: { type: 'betaBuildLocalizations', id: en.id, attributes: { whatsNew } } });
      log('whatsNew', 'updated en-US text');
    }
  } else if (dry) log('whatsNew', 'would create en-US localization');
  else {
    await asc('POST', '/v1/betaBuildLocalizations', {
      data: { type: 'betaBuildLocalizations', attributes: { locale: 'en-US', whatsNew }, relationships: { build: { data: { type: 'builds', id: buildId } } } },
    });
    log('whatsNew', 'created en-US localization');
  }

  // 4. Add to "Client" group
  if (!GROUP_ID) {
    console.log('::warning::TESTFLIGHT_BETA_GROUP_ID is empty: build not added to any group, beta review not submitted. Create the group "Client" and re-run scripts/testflight-release.mjs locally.');
    log('group', 'SKIPPED: TESTFLIGHT_BETA_GROUP_ID is empty. Create the external group "Client" in App Store Connect with this build, set the secret, then re-run this script (it is idempotent); beta review and app_config.ios_latest_build are skipped until then');
    return;
  }
  const groups = await ascAll(`/v1/builds/${buildId}/relationships/betaGroups?limit=200`).catch(() => null);
  const inGroup = groups
    ? groups.some((g) => g.id === GROUP_ID)
    : (await ascAll(`/v1/betaGroups/${GROUP_ID}/relationships/builds?limit=200`)).some((b) => b.id === buildId);
  if (inGroup) log('group', 'already done (in "Client")');
  else if (dry) log('group', 'would add build to "Client"');
  else {
    await asc('POST', `/v1/betaGroups/${GROUP_ID}/relationships/builds`, { data: [{ type: 'builds', id: buildId }] });
    log('group', 'added build to "Client"');
  }

  // 5. Beta App Review
  const sub = await asc('GET', `/v1/builds/${buildId}/betaAppReviewSubmission`, null, { allow404: true });
  if (sub?.data) log('review', `already done (submitted, state ${sub.data.attributes?.betaReviewState})`);
  else if (dry) log('review', 'would submit for beta app review');
  else {
    const r = await asc('POST', '/v1/betaAppReviewSubmissions', {
      data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: buildId } } } },
    });
    log('review', `submitted (state ${r.data?.attributes?.betaReviewState})`);
  }

  // 6. Supabase app_config.ios_latest_build (only raise; never touch ios_min_build)
  const n = Number(buildNum);
  const cur = (await sql('select ios_latest_build from app_config'))[0]?.ios_latest_build;
  if (cur != null && cur >= n) log('app_config', `already done (ios_latest_build=${cur} >= ${n})`);
  else if (dry) log('app_config', `would set ios_latest_build ${cur} -> ${n}`);
  else {
    const rows = await sql(
      `update app_config set ios_latest_build = ${n} where ios_latest_build is null or ios_latest_build < ${n} returning ios_latest_build`,
    );
    log('app_config', rows.length ? `set ios_latest_build ${cur} -> ${n}` : 'unchanged (raced to a higher value)');
  }
}

main()
  .then(() => {
    console.log(`\nSummary (build ${buildNum}${dry ? ', dry run' : ''}):\n  ` + summary.join('\n  '));
  })
  .catch((e) => {
    console.error('\nERROR: ' + e.message);
    if (summary.length) console.error('Done so far:\n  ' + summary.join('\n  '));
    process.exit(1);
  });
