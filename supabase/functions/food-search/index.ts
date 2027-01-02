import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import {
  OFF_FIELDS,
  cachePayload,
  type ImportedFood,
  canonicalBarcode,
  isUsdaSearchBody,
  isUsBarcode,
  offContradicts,
  offSnapshot,
  usdaBarcodeMatch,
  usdaId,
  usdaSearchHits,
  usdaSnapshot,
  fdcSearchTerm,
} from './normalize.ts';

// Food search for the phone and the coach web (N2, plan: sovafit-ops/plans/nutrition/n2-plan.md). POST JSON, the
// signed-in user's JWT (verify_jwt is on, and the user is checked again here). One of:
//   { action: 'search', q, page? }   USDA FoodData Central search → { hits, total } (trimmed). The result is cached by the
//                                    normalized term + page (no user id) for 90 days: a hit takes no quota and calls no
//                                    USDA; when USDA is down an older cached copy still answers.
//   { action: 'open', fdcId }        one USDA food → { food } with version_id (cached through cache_external_food)
//   { action: 'barcode', code }      cache, then Open Food Facts, then USDA Branded → { food } | 404 not_found.
//                                    US codes ask USDA Branded first; so does an Open Food Facts entry whose own numbers
//                                    disagree. A saved Open Food Facts copy answers without a call once it has had these checks.
// food = { source: 'usda'|'off', source_id, version_id, snapshot, attribution? }.
// Errors: 400 invalid_request, 401 unauthorized, 404 not_found, 405, 413 too_large, 429 food_search_busy,
// 502 upstream_unavailable | cache_failed (a search USDA refuses with a JSON 400 is an empty list, not 502), 503 not_configured (no FDC_API_KEY) | quota_unavailable.
// Only the search term, FDC id or barcode leaves for USDA / Open Food Facts: no user id, no profile data.
// Nothing is logged that names a query, barcode or user (food choices are health data).

export const MAX_BODY_BYTES = 2048;
export const MAX_UPSTREAM_BYTES = 1024 * 1024;
/** One upstream attempt gives up after this. */
export const UPSTREAM_TIMEOUT_MS = 4000;
/** A whole request (first attempt, pause, retry, and for a barcode both providers) never takes longer than this. */
export const TOTAL_BUDGET_MS = 8000;
/** A retry only starts when at least this much of the budget is left. */
export const MIN_RETRY_MS = 2000;
/** Pause before the one retry of a timeout, 429 or 5xx. */
export const RETRY_PAUSE_MS = 400;
const FDC_BASE = 'https://api.nal.usda.gov/fdc/v1';
const OFF_BASE = 'https://world.openfoodfacts.org/api/v2/product';
const USER_AGENT = 'Sovafit/1.0 (support@sovafit.app)';
/** A cached food older than this is fetched again (the cached copy still answers if the provider is down). */
const FRESH_DAYS = { usda: 365, off: 90 } as const;
/** A cached search is fresh this long (USDA data changes a few times a year); an older one only answers when USDA is down. */
export const SEARCH_FRESH_DAYS = 90;
const SEARCH_FRESH_MS = SEARCH_FRESH_DAYS * 86_400_000;
/** An empty text search ("no foods found") is trusted for a week only: USDA adds foods, and a wrong empty answer should not last. */
export const SEARCH_EMPTY_FRESH_DAYS = 7;
const SEARCH_EMPTY_FRESH_MS = SEARCH_EMPTY_FRESH_DAYS * 86_400_000;
/** A barcode neither Open Food Facts nor USDA knew is not asked again for this long (each ask costs upstream quota). */
export const BARCODE_MISS_HOURS = 6;
const BARCODE_MISS_MS = BARCODE_MISS_HOURS * 3_600_000;
/** USDA-fallback barcodes remember their food in the search cache under this term (no new table). */
const barcodeKey = (key: string) => `barcode:${key}`;
/** Marks a saved Open Food Facts copy as one that has had the checks (also in the search cache; no search term has a colon). */
const checkedKey = (key: string) => `checked:${key}`;
const isBusy = (e: unknown) => e instanceof Error && e.message === 'busy';
export const OFF_ATTRIBUTION = 'Data from Open Food Facts';
const NO_HITS: SearchResult = { hits: [], total: 0 };

const Request = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('search'),
    q: z.string().trim().min(2).max(60).refine((s) => !/[\u0000-\u001f\u007f]/.test(s)),
    page: z.number().int().min(1).max(20).optional(),
  }),
  z.strictObject({ action: z.literal('open'), fdcId: z.number().int().min(1).max(999_999_999_999) }),
  z.strictObject({ action: z.literal('barcode'), code: z.string().regex(/^[0-9]{8,14}$/) }),
]);

export type Cached = { versionId: string; fetchedAt: string | null; snapshot: ImportedFood };
export type Upstream = 'fdc' | 'off';
export type SearchResult = ReturnType<typeof usdaSearchHits>;
export type CachedSearch = { result: SearchResult; fetchedAt: string };

/** Everything the function needs from the database (service role). Injectable for tests. */
export interface FoodStore {
  /** The user's id for a bearer token, or null when it is not valid. */
  authenticate(authHeader: string): Promise<string | null>;
  /** public.take_food_search_quota: false when a limit is reached. Throws when the check itself fails. */
  takeQuota(userId: string, upstream: Upstream): Promise<boolean>;
  findCached(kind: 'usda' | 'off', sourceId: string): Promise<Cached | null>;
  /** public.get_food_search_cache: the cached result for a normalized term and page (any age), or null. */
  getSearch(q: string, page: number): Promise<CachedSearch | null>;
  /** public.put_food_search_cache. */
  putSearch(q: string, page: number, result: SearchResult): Promise<void>;
  /** public.cache_external_food: returns the current version id. */
  cache(payload: ReturnType<typeof cachePayload>): Promise<string>;
}

export interface HandlerDeps {
  store: FoodStore;
  /** Undefined when the FDC_API_KEY secret is not set. */
  fdcApiKey: string | undefined;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  /** Pause before the one retry of an upstream timeout, 429 or 5xx. */
  retryPauseMs?: number;
  /** Total time one request may spend on upstream calls. */
  budgetMs?: number;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return bytes;
}

class UpstreamError extends Error {
  /**
   * retryable: a timeout, 429, 5xx or a 400 HTML page (the same call may work a moment later).
   * refused: USDA refused the request itself (a JSON 400), so the same call will fail again.
   */
  constructor(message: string, readonly retryable = false, readonly refused = false) {
    super(message);
  }
}
class NotFound extends Error {}

/** One line per failed upstream attempt: the reason class and HTTP status only, never the query, user or key. */
const logUpstream = (what: string) => console.log(`food-search upstream ${what}`);

async function fetchOnce(url: string, headers: Record<string, string>, f: typeof fetch, timeoutMs: number, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    const common = { accept: 'application/json', 'user-agent': USER_AGENT, ...headers };
    res = await f(url, {
      ...(body === undefined
        ? { headers: common }
        : { method: 'POST', headers: { ...common, 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const timeout = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
    logUpstream(timeout ? 'reason=timeout' : 'reason=network');
    throw new UpstreamError('request', timeout);
  }
  try {
    if (res.status === 404) throw new NotFound();
    if (res.status === 400) {
      // USDA answers a JSON 400 when it refuses the request itself (an unmatched bracket in a search term), and at random
      // a 400 HTML page from its front end (seen on GET /foods/search for plain terms): that one passes, like a 5xx.
      const json = /json/i.test(res.headers.get('content-type') ?? '');
      logUpstream(`status=400 kind=${json ? 'json' : 'html'}`);
      throw new UpstreamError('status', !json, json);
    }
    if (!res.ok || !res.body) {
      logUpstream(`status=${res.status}`);
      throw new UpstreamError('status', res.status === 429 || res.status >= 500);
    }
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_UPSTREAM_BYTES) {
      logUpstream('reason=size');
      throw new UpstreamError('size');
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_UPSTREAM_BYTES) {
        await reader.cancel();
        logUpstream('reason=size');
        throw new UpstreamError('size');
      }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder().decode(concat(chunks, total)));
  } catch (e) {
    if (e instanceof UpstreamError || e instanceof NotFound) throw e;
    logUpstream('reason=body');
    throw new UpstreamError('body');
  } finally {
    // Free the connection when we stopped early.
    await res.body?.cancel().catch(() => {});
  }
}

/** The time left for one request: all its upstream attempts share `deadline`. `retry` is false when a stale copy can answer instead. */
export type Budget = { now: () => number; deadline: number; retry: boolean; pauseMs: number };

/**
 * GET json (POST when `body` is given, sent as JSON) with a timeout, no redirects and a hard size cap. Throws UpstreamError
 * on anything but a clean 200. A timeout, 429, 5xx or 400 HTML page is tried once more after a short pause (it takes no extra quota), but only when the request's
 * budget still has MIN_RETRY_MS left and no stale copy can answer instead. No attempt runs past the deadline.
 */
export async function fetchJson(
  url: string, headers: Record<string, string>, f: typeof fetch, attemptMs: number, budget: Budget, body?: unknown,
): Promise<unknown> {
  const left = () => budget.deadline - budget.now();
  if (left() <= 0) throw new UpstreamError('budget');
  try {
    return await fetchOnce(url, headers, f, Math.min(attemptMs, left()), body);
  } catch (e) {
    if (!(e instanceof UpstreamError) || !e.retryable || !budget.retry || left() - budget.pauseMs < MIN_RETRY_MS) throw e;
    await new Promise((r) => setTimeout(r, budget.pauseMs));
    return await fetchOnce(url, headers, f, Math.min(attemptMs, left()), body);
  }
}

async function readBody(req: Request): Promise<unknown | 'too_large' | 'invalid'> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return 'too_large';
  if (!req.body) return 'invalid';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder().decode(concat(chunks, total)));
  } catch {
    return 'invalid';
  }
}

export function createHandler(deps: HandlerDeps) {
  const { store } = deps;
  const f = deps.fetch ?? fetch;
  const clock = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const pause = deps.retryPauseMs ?? RETRY_PAUSE_MS;
  const totalMs = deps.budgetMs ?? TOTAL_BUDGET_MS;

  const isFresh = (c: Cached, kind: 'usda' | 'off') =>
    c.fetchedAt !== null && clock() - Date.parse(c.fetchedAt) < FRESH_DAYS[kind] * 86_400_000;

  const food = (source: 'usda' | 'off', sourceId: string, versionId: string, snapshot: ImportedFood) => ({
    food: { source, source_id: sourceId, version_id: versionId, snapshot, ...(source === 'off' ? { attribution: OFF_ATTRIBUTION } : {}) },
  });

  /** A request's time budget; `retry` is false when a stale cached copy can answer after the first failure. */
  const budgetFor = (retry: boolean): Budget => ({ now: clock, deadline: clock() + totalMs, retry, pauseMs: pause });

  /** A USDA call: GET with `params`, or POST with a JSON `body`. */
  async function fdc(userId: string, path: string, req: { params?: Record<string, string>; body?: unknown }, budget: Budget): Promise<unknown> {
    if (!deps.fdcApiKey) throw new Error('not_configured');
    if (!(await store.takeQuota(userId, 'fdc'))) throw new Error('busy');
    const qs = new URLSearchParams(req.params ?? {}).toString();
    // The key goes in a header, never in the URL (URLs end up in logs).
    return await fetchJson(`${FDC_BASE}${path}${qs ? `?${qs}` : ''}`, { 'x-api-key': deps.fdcApiKey }, f, timeoutMs, budget, req.body);
  }

  /** USDA search as POST with a JSON body: the GET form answers a 400 HTML page at random for plain terms. */
  const fdcSearch = (userId: string, body: Record<string, unknown>, budget: Budget) => fdc(userId, '/foods/search', { body }, budget);

  async function search(userId: string, rawQ: string, page: number) {
    const q = fdcSearchTerm(rawQ);
    // Nothing searchable left (only brackets, quotes ...): no USDA call, no quota, no cache.
    if (q.length < 2) return json(NO_HITS);
    // The cache is an optimisation: if it cannot be read or written, the search still works.
    // Only the first page is kept: deeper pages are rare and would let one account fill the table with 20 pages a term.
    const cached = page === 1 ? await store.getSearch(q, page).catch(() => null) : null;
    if (cached && clock() - Date.parse(cached.fetchedAt) < (cached.result.hits.length === 0 ? SEARCH_EMPTY_FRESH_MS : SEARCH_FRESH_MS)) return json(cached.result);
    try {
      const body = await fdcSearch(userId, {
        query: q,
        pageSize: 12,
        pageNumber: page,
        dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded'],
      }, budgetFor(!cached?.result.hits.length));
      // An answer without its foods list is a broken answer, not "no results": never cached for everyone.
      if (!isUsdaSearchBody(body)) throw new UpstreamError('shape');
      const result = usdaSearchHits(body);
      if (page === 1) await store.putSearch(q, page, result).catch(() => {});
      return json(result);
    } catch (e) {
      // The USDA call failed or the quota is busy: an old saved answer with foods in it is better than an error.
      // An old EMPTY answer is not: it would say "nothing found" when we simply could not ask, so the error stands.
      if (cached && cached.result.hits.length > 0 && (e instanceof UpstreamError || isBusy(e))) return json(cached.result);
      // USDA refused this term (a JSON 400): answer "no USDA results" so the phone still shows its own foods, not an error.
      // Not cached, so a USDA-side fix is picked up at once. A 400 HTML page is a passing failure and stays a 502.
      if (e instanceof UpstreamError && e.refused) return json(NO_HITS);
      throw e;
    }
  }

  async function cacheAndReply(kind: 'usda' | 'off', sourceId: string, snapshot: ImportedFood) {
    let versionId: string;
    try {
      versionId = await store.cache(cachePayload(kind, sourceId, snapshot, new Date(clock()).toISOString()));
    } catch {
      return json({ error: 'cache_failed' }, 502);
    }
    return json(food(kind, sourceId, versionId, snapshot));
  }

  async function open(userId: string, id: string) {
    const cached = await store.findCached('usda', id);
    if (cached && isFresh(cached, 'usda')) return json(food('usda', id, cached.versionId, cached.snapshot));
    try {
      const body = await fdc(userId, `/food/${id}`, { params: { format: 'full' } }, budgetFor(!cached));
      const snap = usdaSnapshot(body);
      if (!snap || usdaId(body) !== id) throw new UpstreamError('shape');
      return await cacheAndReply('usda', id, snap);
    } catch (e) {
      if (cached && (e instanceof UpstreamError || isBusy(e))) return json(food('usda', id, cached.versionId, cached.snapshot));
      throw e;
    }
  }

  async function barcode(userId: string, rawCode: string) {
    // UPC-A and EAN-13 are one product: one key, whichever form was scanned. Foods cached before this used the scanned form.
    const code = canonicalBarcode(rawCode);
    const cached = (await store.findCached('off', code)) ?? (rawCode !== code ? await store.findCached('off', rawCode) : null);
    // The marker's date, not the copy's, says how fresh it is: an unchanged copy keeps its first date in the database.
    const checked = cached ? await store.getSearch(checkedKey(code), 1).catch(() => null) : null;
    if (cached && checked && clock() - Date.parse(checked.fetchedAt) < FRESH_DAYS.off * 86_400_000) return json({ ...food('off', code, cached.versionId, cached.snapshot) });
    // A USDA-fallback barcode: the food it found last time (the search cache remembers it), or a recent "nobody knows it".
    const known = await store.getSearch(barcodeKey(code), 1).catch(() => null);
    if (known) {
      const hit = known.result.hits[0];
      if (hit) {
        const usda = await store.findCached('usda', hit.fdc_id).catch(() => null);
        if (usda && isFresh(usda, 'usda')) return json(food('usda', hit.fdc_id, usda.versionId, usda.snapshot));
      } else if (!(cached && isFresh(cached, 'off')) && clock() - Date.parse(known.fetchedAt) < BARCODE_MISS_MS) {
        return json({ error: 'not_found' }, 404);
      }
    }
    const budget = budgetFor(!cached);
    // True only when Open Food Facts really answered that it has no usable product (404, status 0, or a product we cannot use).
    // A timeout, 5xx, 429, broken body or {} says nothing about the product, so the USDA fallback's result is not stored then.
    let offAnswered = false;
    type Usda = { match: ReturnType<typeof usdaBarcodeMatch> } | { error: unknown };
    /** One USDA Branded lookup. A failure is kept, not thrown: Open Food Facts may still answer. */
    const askUsda = async (query: string, b: Budget): Promise<Usda> => {
      try {
        const body = await fdcSearch(userId, { query, dataType: ['Branded'], pageSize: 5 }, b);
        if (!isUsdaSearchBody(body)) throw new UpstreamError('shape');
        return { match: usdaBarcodeMatch(body, rawCode) };
      } catch (error) {
        return { error };
      }
    };
    /** Saves a USDA answer and remembers it for this barcode. */
    const useUsda = async (match: NonNullable<ReturnType<typeof usdaBarcodeMatch>>, remember: boolean) => {
      const reply = await cacheAndReply('usda', match.id, match.snapshot);
      if (reply.status === 200 && remember) {
        const p = match.snapshot.per100g;
        const hit = { fdc_id: match.id, name: match.snapshot.name, brand: match.snapshot.brand, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat };
        await store.putSearch(barcodeKey(code), 1, { hits: [hit], total: 1 }).catch(() => {});
      }
      return reply;
    };
    try {
      // A US code: USDA's label data from the maker comes before what volunteers typed. No retry, to leave time for the next.
      let usda: Usda | null = isUsBarcode(code) && deps.fdcApiKey ? await askUsda(code.slice(1), { ...budget, retry: false }) : null;
      if (usda && 'match' in usda && usda.match) return await useUsda(usda.match, true);
      try {
        if (!(await store.takeQuota(userId, 'off'))) throw new Error('busy');
        const body = await fetchJson(`${OFF_BASE}/${rawCode}?fields=${OFF_FIELDS}`, {}, f, timeoutMs, budget);
        const product = typeof body === 'object' && body !== null ? (body as { status?: unknown; product?: unknown }) : {};
        const snap = product.status === 1 ? offSnapshot(product.product) : null;
        if (snap) {
          if (offContradicts(product.product) && deps.fdcApiKey) {
            usda ??= await askUsda(rawCode, budget);
            if ('match' in usda && usda.match) return await useUsda(usda.match, true);
          }
          const reply = await cacheAndReply('off', code, snap);
          // Not marked when USDA could not be asked, so the next scan asks again.
          if (reply.status === 200 && !(usda && 'error' in usda)) await store.putSearch(checkedKey(code), 1, { hits: [], total: 0 }).catch(() => {});
          return reply;
        }
        offAnswered = product.status === 0 || product.status === 1;
      } catch (e) {
        if (e instanceof NotFound) offAnswered = true;
        // Not in Open Food Facts, or it is down: try USDA Branded below. A busy answer still stops here.
        if (!(e instanceof NotFound) && !(e instanceof UpstreamError)) throw e;
        if (e instanceof UpstreamError && cached) return json(food('off', code, cached.versionId, cached.snapshot));
      }
      if (!deps.fdcApiKey) return json({ error: 'not_found' }, 404);
      usda ??= await askUsda(rawCode, budget);
      if ('error' in usda) throw usda.error;
      const match = usda.match;
      if (!match) {
        // Open Food Facts said nothing usable ({}, a timeout, a broken body) and USDA has no match: the saved Open Food
        // Facts copy still stands, rather than telling the person nobody knows this product.
        // A copy still within its 90 days stands too: looking it over again must not make a saved product disappear.
        if (cached && (!offAnswered || isFresh(cached, 'off'))) return json(food('off', code, cached.versionId, cached.snapshot));
        // A real "USDA does not know it" (a valid answer with no match): remembered for a while. A 400, 429, timeout or broken body threw above and is never stored.
        if (offAnswered) await store.putSearch(barcodeKey(code), 1, { hits: [], total: 0 }).catch(() => {});
        return json({ error: 'not_found' }, 404);
      }
      return await useUsda(match, offAnswered);
    } catch (e) {
      if (cached && (e instanceof UpstreamError || isBusy(e))) return json(food('off', code, cached.versionId, cached.snapshot));
      throw e;
    }
  }

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
    let userId: string | null;
    try {
      userId = await store.authenticate(authHeader);
    } catch {
      return json({ error: 'unauthorized' }, 401);
    }
    if (!userId) return json({ error: 'unauthorized' }, 401);

    const raw = await readBody(req);
    if (raw === 'too_large') return json({ error: 'too_large' }, 413);
    const parsed = raw === 'invalid' ? null : Request.safeParse(raw);
    if (!parsed?.success) return json({ error: 'invalid_request' }, 400);
    const input = parsed.data;

    try {
      if (input.action === 'search') {
        return await search(userId, input.q, input.page ?? 1);
      }
      if (input.action === 'open') return await open(userId, String(input.fdcId));
      return await barcode(userId, input.code);
    } catch (e) {
      if (e instanceof NotFound) return json({ error: 'not_found' }, 404);
      if (e instanceof UpstreamError) return json({ error: 'upstream_unavailable' }, 502);
      if (e instanceof Error && e.message === 'busy') return json({ error: 'food_search_busy' }, 429);
      if (e instanceof Error && e.message === 'not_configured') return json({ error: 'not_configured' }, 503);
      // The quota check itself failed: refuse rather than call out unmetered.
      return json({ error: 'quota_unavailable' }, 503);
    }
  };
}

/** A column's number; null stays null (unknown), where Number(null) would say 0. */
const numOrNull = (v: number | null) => (v === null ? null : Number(v));

type VersionRow = {
  id: string; name: string; brand: string | null; kcal: number; protein_g: number; carbs_g: number; fat_g: number;
  fiber_g: number | null; sugar_g: number | null; sat_fat_g: number | null; sodium_mg: number | null; micros: Record<string, number>;
  servings: { label: string; grams: number }[]; source_fetched_at: string | null;
};

export function createStore(admin: SupabaseClient, caller: (authHeader: string) => SupabaseClient): FoodStore {
  return {
    async authenticate(authHeader) {
      const { data, error } = await caller(authHeader).auth.getUser(authHeader.slice('Bearer '.length));
      return error || !data.user ? null : data.user.id;
    },
    async takeQuota(userId, upstream) {
      const { data, error } = await admin.rpc('take_food_search_quota', { p_user_id: userId, p_upstream: upstream });
      if (error) throw new Error('quota');
      return data === true;
    },
    async findCached(kind, sourceId) {
      const { data: foodRow } = await admin.from('foods').select('current_version_id')
        .eq('kind', kind).eq('source_id', sourceId).is('deleted_at', null).maybeSingle();
      if (!foodRow?.current_version_id) return null;
      const { data: v } = await admin.from('food_versions')
        .select('id,name,brand,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,sat_fat_g,sodium_mg,micros,servings,source_fetched_at')
        .eq('id', foodRow.current_version_id).maybeSingle<VersionRow>();
      if (!v) return null;
      return {
        versionId: v.id,
        fetchedAt: v.source_fetched_at,
        snapshot: {
          name: v.name, brand: v.brand, source: kind,
          per100g: {
            kcal: Number(v.kcal), protein: Number(v.protein_g), carbs: Number(v.carbs_g), fat: Number(v.fat_g),
            fiber: numOrNull(v.fiber_g), sugar: numOrNull(v.sugar_g), satFat: numOrNull(v.sat_fat_g), sodium: numOrNull(v.sodium_mg),
            micros: v.micros ?? {},
          },
          servings: v.servings ?? [],
        },
      };
    },
    async getSearch(q, page) {
      const { data, error } = await admin.rpc('get_food_search_cache', { p_q: q, p_page: page });
      if (error) throw new Error('search_cache');
      const row = Array.isArray(data) ? (data[0] as { response?: unknown; fetched_at?: unknown } | undefined) : undefined;
      const r = row?.response as Partial<SearchResult> | undefined;
      if (!row || typeof row.fetched_at !== 'string' || !r || !Array.isArray(r.hits) || typeof r.total !== 'number') return null;
      return { result: { hits: r.hits, total: r.total }, fetchedAt: row.fetched_at };
    },
    async putSearch(q, page, result) {
      const { error } = await admin.rpc('put_food_search_cache', { p_q: q, p_page: page, p_response: result });
      if (error) throw new Error('search_cache');
    },
    async cache(payload) {
      const { data, error } = await admin.rpc('cache_external_food', { p_payload: payload });
      if (error || typeof data !== 'string') throw new Error('cache');
      return data;
    },
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(env.get('SUPABASE_URL')!, secretKey(env), opts);
  const anon = publishableKey(env);
  const caller = (authHeader: string) =>
    createClient(env.get('SUPABASE_URL')!, anon, { global: { headers: { Authorization: authHeader } }, ...opts });
  Deno.serve(
    withErrorReporting(
      'fn:food-search',
      createHandler({ store: createStore(admin, caller), fdcApiKey: env.get('FDC_API_KEY') || undefined }),
    ),
  );
}
