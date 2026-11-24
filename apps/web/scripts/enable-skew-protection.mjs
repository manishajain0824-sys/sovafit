/* global process, console */
// Turns on what skew protection needs at deploy time (docs/runbooks/staging.md, "Keep open tabs working across
// deploys"), only in the deploy workflow and only when WEB_SKEW_PROTECTION is on:
// - `preview_urls`: every uploaded version gets its own address (<version>-<worker>.<subdomain>.workers.dev), which is
//   where requests from an older tab are sent;
// - the Worker variables CF_WORKER_NAME and CF_PREVIEW_DOMAIN, which the Worker reads to build that address and the
//   deploy command reads to list the older versions.
// It edits wrangler.jsonc in the CI checkout only (never committed). Usage:
//   node scripts/enable-skew-protection.mjs <wrangler.jsonc> <worker name> <workers.dev subdomain>
import { readFileSync, writeFileSync } from 'node:fs';

const [file, worker, subdomain] = process.argv.slice(2);
const SAFE = /^[a-z0-9][a-z0-9-]*$/;
if (!file || !worker || !subdomain || !SAFE.test(worker) || !SAFE.test(subdomain)) {
  console.error('usage: enable-skew-protection.mjs <wrangler.jsonc> <worker name> <workers.dev subdomain> (lowercase letters, digits, dashes)');
  process.exit(1);
}
const text = readFileSync(file, 'utf8');
if (/"preview_urls"|"vars"/.test(text)) {
  console.error(`${file} already sets preview_urls or vars; update this script to merge them.`);
  process.exit(1);
}
const at = text.indexOf('{');
if (at < 0) {
  console.error(`${file} has no top-level object`);
  process.exit(1);
}
const insert = `\n  "preview_urls": true,\n  "vars": { "CF_WORKER_NAME": "${worker}", "CF_PREVIEW_DOMAIN": "${subdomain}" },`;
writeFileSync(file, text.slice(0, at + 1) + insert + text.slice(at + 1));
console.log(`Skew protection: preview URLs on, ${worker} on ${subdomain}.workers.dev`);
