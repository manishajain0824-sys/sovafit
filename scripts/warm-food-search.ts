/**
 * Warm the food-search cache (food_search_cache) through the deployed food-search function. Not run automatically.
 *
 * It sends each term in a text file (one per line, blank lines and lines starting with # are skipped) as a search,
 * page 1, so the result is cached for 90 days and real users' first search of that term takes no USDA quota.
 *
 * Usage:
 *   FOOD_SEARCH_URL=https://<project>.supabase.co/functions/v1/food-search \
 *   FOOD_SEARCH_TOKEN=<access token of a dedicated warm-up user> \
 *   npx tsx scripts/warm-food-search.ts [terms-file] [--dry-run]
 *
 * terms-file defaults to supabase/seed/popular-food-searches.txt. The function checks a signed-in user's token, so the
 * credential is a user access token (JWT), not the service-role key; read from the environment only, never from a file
 * or argument, and never logged. The warm-up user is held to the normal per-user quota (30 a minute, 400 a day), so the
 * script waits 4.5 s between calls (13 a minute) and stops at once on a 429 (busy) or any auth error.
 * Run it overnight: the 4.5 s pace is about 800 calls an hour, under the USDA key's 1,000 an hour that real users share.
 * One user is also capped at 400 calls a day, so a list of about 1,000 terms needs 3 nights (split the file; terms already cached take no quota) or a token per warm-up user. Rerun it quarterly and after big USDA releases
 * (an entry older than 90 days is fetched again anyway).
 * Terms already cached answer without quota or USDA, but are still paced. --dry-run lists the terms and calls nothing.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PACE_MS = 4500;
const DEFAULT_FILE = 'supabase/seed/popular-food-searches.txt';

export function parseTerms(text: string): string[] {
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().replace(/\s+/g, ' ').toLowerCase();
    if (t.length >= 2 && t.length <= 60 && !t.startsWith('#')) seen.add(t);
  }
  return [...seen];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');
  const file = resolve(args.find((a) => !a.startsWith('--')) ?? DEFAULT_FILE);
  const terms = parseTerms(readFileSync(file, 'utf8'));
  if (dry) {
    console.log(`${terms.length} terms from ${file} (dry run, nothing called)`);
    return;
  }
  const url = process.env.FOOD_SEARCH_URL;
  const token = process.env.FOOD_SEARCH_TOKEN;
  if (!url || !token) throw new Error('Set FOOD_SEARCH_URL and FOOD_SEARCH_TOKEN (see the header of this file).');
  console.log(`Warming ${terms.length} terms, about ${Math.ceil((terms.length * PACE_MS) / 60000)} minutes.`);
  let ok = 0;
  let failed = 0;
  for (const [i, q] of terms.entries()) {
    if (i > 0) await sleep(PACE_MS);
    let status: number;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'search', q, page: 1 }),
        signal: AbortSignal.timeout(15000),
      });
      status = res.status;
      await res.body?.cancel();
    } catch {
      status = 0;
    }
    if (status === 200) ok++;
    else failed++;
    console.log(`${i + 1}/${terms.length} ${q}: ${status === 200 ? 'ok' : `failed (${status || 'no answer'})`}`);
    if (status === 429 || status === 401 || status === 503) {
      console.error('Stopping: the function is busy, refused the token or is not configured.');
      break;
    }
  }
  console.log(`Done: ${ok} ok, ${failed} failed.`);
}

if (process.argv[1] && /warm-food-search\.ts$/.test(process.argv[1])) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : 'failed');
    process.exit(1);
  });
}
