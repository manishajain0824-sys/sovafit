import { assert, assertEquals } from '@std/assert';
import type { FoodSnapshot } from '@caltracker/shared';
import { MAX_BODY_BYTES, MAX_UPSTREAM_BYTES, createHandler, type Cached, type CachedSearch, type FoodStore, type Upstream } from './index.ts';

// Handler tests with a fake store and a fake fetch: no network, no database.

const USER = '11111111-1111-1111-1111-111111111111';
const NOW = Date.parse('2026-12-12T10:00:00Z');

const usdaFood = (id = 171077) => ({
  fdcId: id, description: 'Chicken breast, raw', dataType: 'SR Legacy',
  foodNutrients: [
    { nutrient: { id: 1008, unitName: 'kcal' }, amount: 120 }, { nutrient: { id: 1003, unitName: 'g' }, amount: 22.5 },
    { nutrient: { id: 1005, unitName: 'g' }, amount: 0 }, { nutrient: { id: 1004, unitName: 'g' }, amount: 2.6 },
  ],
  foodPortions: [{ amount: 1, modifier: 'breast', gramWeight: 174 }],
});
const offBody = () => ({
  status: 1,
  product: {
    product_name: 'Muesli', brands: 'Acme, Other', serving_size: '40 g', serving_quantity: 40,
    nutriments: { 'energy-kcal_100g': 370, proteins_100g: 9, carbohydrates_100g: 62, fat_100g: 7, sodium_100g: 0.05 },
  },
});

function fakeStore(over: Partial<FoodStore> & { cached?: Cached | null; quota?: boolean; searchCached?: CachedSearch | null } = {}) {
  const calls = { quota: [] as Upstream[], cached: [] as string[], cache: [] as unknown[], searchGet: [] as string[], searchPut: [] as unknown[] };
  const store: FoodStore = {
    authenticate: over.authenticate ?? ((h) => Promise.resolve(h === 'Bearer good' ? USER : null)),
    takeQuota: over.takeQuota ?? ((_u, up) => {
      calls.quota.push(up);
      return Promise.resolve(over.quota ?? true);
    }),
    findCached: over.findCached ?? ((_k, id) => {
      calls.cached.push(id);
      return Promise.resolve(over.cached ?? null);
    }),
    getSearch: over.getSearch ?? ((q, page) => {
      calls.searchGet.push(`${q}|${page}`);
      return Promise.resolve(over.searchCached ?? null);
    }),
    putSearch: over.putSearch ?? ((q, page, result) => {
      calls.searchPut.push({ q, page, result });
      return Promise.resolve();
    }),
    cache: over.cache ?? ((p) => {
      calls.cache.push(p);
      return Promise.resolve('ver-1');
    }),
  };
  return { store, calls };
}

type Route = (url: string) => Response | Promise<Response>;
function fakeFetch(route: Route) {
  const seen: { url: string; headers: Headers; method: string; body: string | null }[] = [];
  const f = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, headers: new Headers(init?.headers), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : null });
    return Promise.resolve(route(url));
  }) as typeof fetch;
  return { f, seen };
}
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
/** USDA refusing the search itself (seen for an unmatched bracket): a JSON 400. */
const badJson = () => new Response('{"error":{"code":"API_ERROR","message":"Invalid request. Please try again."}}', { status: 400, headers: { 'content-type': 'application/json' } });
/** USDA's front end failing at random (seen on GET for plain terms): a 400 HTML page. */
const badHtml = () => new Response('<html><body>Bad Request</body></html>', { status: 400, headers: { 'content-type': 'text/html' } });
/** The JSON body a call sent. */
const sentBody = (s: { body: string | null }) => JSON.parse(s.body ?? 'null');

function call(body: unknown, opts: { auth?: string | null; method?: string; store?: ReturnType<typeof fakeStore>; route?: Route; key?: string | null; timeoutMs?: number; now?: () => number } = {}) {
  const s = opts.store ?? fakeStore();
  const net = fakeFetch(opts.route ?? (() => ok({})));
  const handler = createHandler({
    store: s.store, fdcApiKey: opts.key === null ? undefined : (opts.key ?? 'test-key'), fetch: net.f, now: opts.now ?? (() => NOW), timeoutMs: opts.timeoutMs, retryPauseMs: 0,
  });
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.auth !== null) headers.Authorization = opts.auth ?? 'Bearer good';
  const req = new Request('http://x/food-search', { method: opts.method ?? 'POST', headers, body: opts.method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  return handler(req).then(async (res) => ({ res, json: res.status === 204 ? null : await res.json(), net, store: s }));
}

Deno.test('auth: no header or a bad token is 401 and nothing is fetched', async () => {
  for (const auth of [null, 'Basic x', 'Bearer bad']) {
    const r = await call({ action: 'search', q: 'chicken' }, { auth });
    assertEquals(r.res.status, 401);
    assertEquals(r.net.seen.length, 0);
    assertEquals(r.store.calls.quota.length, 0);
  }
});

Deno.test('method: GET is 405, OPTIONS answers CORS', async () => {
  assertEquals((await call({}, { method: 'GET' })).res.status, 405);
  const o = await call({}, { method: 'OPTIONS' });
  assertEquals(o.res.status, 204);
});

Deno.test('validation: malformed bodies and fields are 400, never fetched', async () => {
  const bad: unknown[] = [
    'not json', '[]', {}, { action: 'nope' }, { action: 'search' }, { action: 'search', q: 'a' }, { action: 'search', q: 'x'.repeat(61) },
    { action: 'search', q: 'ok', page: 0 }, { action: 'search', q: 'ok', page: 21 }, { action: 'search', q: 'ok', extra: 1 },
    { action: 'search', q: 'bad\u0000char' }, { action: 'open', fdcId: '171077' }, { action: 'open', fdcId: 1.5 }, { action: 'open', fdcId: -1 },
    { action: 'barcode', code: '1234567' }, { action: 'barcode', code: '123456789012345' }, { action: 'barcode', code: '12345678a' },
    { action: 'barcode', code: 'https://evil.test/x' }, { action: 'barcode', code: '../../x' },
  ];
  for (const b of bad) {
    const r = await call(b);
    assertEquals(r.res.status, 400, JSON.stringify(b));
    assertEquals(r.net.seen.length, 0);
  }
});

Deno.test('validation: an oversized body is 413', async () => {
  const r = await call({ action: 'search', q: 'x'.repeat(MAX_BODY_BYTES) });
  assertEquals(r.res.status, 413);
  assertEquals(r.net.seen.length, 0);
});

Deno.test('search: calls USDA with the key in a header, only the term leaves, returns trimmed hits', async () => {
  const r = await call({ action: 'search', q: ' chicken ', page: 2 }, {
    route: () => ok({ totalHits: 99, foods: [usdaFood(), { fdcId: 5, description: 'No energy', foodNutrients: [] }, 'junk'] }),
  });
  assertEquals(r.res.status, 200);
  assertEquals(r.json.total, 99);
  assertEquals(r.json.hits, [{ fdc_id: '171077', name: 'Chicken breast, raw', brand: null, kcal: 120, protein: 22.5, carbs: 0, fat: 2.6 }]);
  const seen = r.net.seen[0];
  // POST with a JSON body (USDA's GET form fails at random); the term is not in the URL.
  assertEquals([seen.method, seen.url], ['POST', 'https://api.nal.usda.gov/fdc/v1/foods/search']);
  assertEquals(seen.headers.get('content-type'), 'application/json');
  assertEquals(sentBody(seen), { query: 'chicken', pageSize: 12, pageNumber: 2, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded'] });
  assert(!seen.body!.includes('test-key') && !seen.body!.includes(USER));
  assert(!seen.url.includes('test-key') && !seen.url.includes(USER));
  assertEquals(seen.headers.get('x-api-key'), 'test-key');
  assert(!JSON.stringify([...seen.headers]).includes(USER));
  assertEquals(r.store.calls.quota, ['fdc']);
  assertEquals(r.store.calls.cache.length, 0);
});

const HITS = { hits: [{ fdc_id: '1', name: 'Rice, cooked', brand: null, kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 }], total: 1 };
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

Deno.test('search cache: a fresh hit answers with no quota and no upstream call', async () => {
  const store = fakeStore({ searchCached: { result: HITS, fetchedAt: ago(89) } });
  const r = await call({ action: 'search', q: 'rice' }, { store });
  assertEquals(r.res.status, 200);
  assertEquals(r.json, HITS);
  assertEquals(r.net.seen.length, 0);
  assertEquals(store.calls.quota.length, 0);
  assertEquals(store.calls.searchPut.length, 0);
});

Deno.test('search cache: a miss takes quota, calls USDA once and stores the trimmed result', async () => {
  const store = fakeStore();
  const r = await call({ action: 'search', q: 'chicken' }, { store, route: () => ok({ totalHits: 5, foods: [usdaFood()] }) });
  assertEquals(r.res.status, 200);
  assertEquals(r.net.seen.length, 1);
  assertEquals(store.calls.quota, ['fdc']);
  assertEquals(store.calls.searchGet, ['chicken|1']);
  assertEquals(store.calls.searchPut, [{ q: 'chicken', page: 1, result: r.json }]);
});

Deno.test('search cache: only page 1 is kept (a deeper page is never read or written, so one account cannot fill the table)', async () => {
  const store = fakeStore();
  const r = await call({ action: 'search', q: 'chicken', page: 3 }, { store, route: () => ok({ totalHits: 5, foods: [usdaFood()] }) });
  assertEquals(r.res.status, 200);
  assertEquals([store.calls.searchGet, store.calls.searchPut], [[], []]);
});

Deno.test('search: a USDA 200 without its foods list is a broken answer (502), never cached as "no results"', async () => {
  for (const body of [{}, { foods: 'x' }, { error: 'oops' }]) {
    const store = fakeStore();
    const r = await call({ action: 'search', q: 'rice' }, { store, route: () => ok(body) });
    assertEquals([r.res.status, store.calls.searchPut.length], [502, 0]);
  }
  const empty = fakeStore();
  const real = await call({ action: 'search', q: 'zzzz' }, { store: empty, route: () => ok({ totalHits: 0, foods: [] }) });
  assertEquals([real.res.status, empty.calls.searchPut.length], [200, 1]);
});

Deno.test('search cache: an entry older than 90 days is fetched again and replaced', async () => {
  const store = fakeStore({ searchCached: { result: HITS, fetchedAt: ago(91) } });
  const r = await call({ action: 'search', q: 'rice' }, { store, route: () => ok({ totalHits: 5, foods: [usdaFood()] }) });
  assertEquals(r.net.seen.length, 1);
  assertEquals(r.json.total, 5);
  assertEquals(store.calls.searchPut.length, 1);
});

Deno.test('search cache: the freshness boundary is 90 days', async () => {
  const at = async (fetchedAt: string) => {
    const store = fakeStore({ searchCached: { result: HITS, fetchedAt } });
    await call({ action: 'search', q: 'rice' }, { store, route: () => ok({ foods: [usdaFood()] }) });
    return store.calls.quota.length;
  };
  assertEquals(await at(new Date(NOW - 90 * 86_400_000 + 1000).toISOString()), 0);
  assertEquals(await at(new Date(NOW - 90 * 86_400_000 - 1000).toISOString()), 1);
});

Deno.test('search cache: USDA down serves a stale entry; with none it is 502', async () => {
  const down = () => new Response('', { status: 500 });
  const store = fakeStore({ searchCached: { result: HITS, fetchedAt: ago(120) } });
  const r = await call({ action: 'search', q: 'rice' }, { store, route: down });
  assertEquals(r.res.status, 200);
  assertEquals(r.json, HITS);
  assertEquals(store.calls.searchPut.length, 0);
  const none = await call({ action: 'search', q: 'rice' }, { route: down });
  assertEquals(none.res.status, 502);
  assertEquals(none.json, { error: 'upstream_unavailable' });
});

Deno.test('search cache: a busy quota serves the stale entry; with none it is still 429', async () => {
  const store = fakeStore({ quota: false, searchCached: { result: HITS, fetchedAt: ago(120) } });
  const r = await call({ action: 'search', q: 'rice' }, { store });
  assertEquals([r.res.status, r.json, r.net.seen.length], [200, HITS, 0]);
  const none = await call({ action: 'search', q: 'rice' }, { store: fakeStore({ quota: false }) });
  assertEquals([none.res.status, none.json], [429, { error: 'food_search_busy' }]);
});

Deno.test('open: a busy quota serves the stale food', async () => {
  const snap: FoodSnapshot = { name: 'S', brand: null, source: 'usda', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  const store = fakeStore({ quota: false, cached: { versionId: 'v8', fetchedAt: '2020-01-01T00:00:00Z', snapshot: snap } });
  const r = await call({ action: 'open', fdcId: 5 }, { store });
  assertEquals([r.res.status, r.json.food.version_id], [200, 'v8']);
});

Deno.test('search cache: the key is normalized (trim, lowercase, spaces collapsed) and holds no user id', async () => {
  const store = fakeStore();
  await call({ action: 'search', q: '  Diet   COKE ' }, { store, route: () => ok({ foods: [usdaFood()] }) });
  assertEquals(store.calls.searchGet, ['diet coke|1']);
  assertEquals((store.calls.searchPut[0] as { q: string }).q, 'diet coke');
  assert(!JSON.stringify(store.calls.searchPut).includes(USER));
});

Deno.test('search cache: a broken cache (read and write fail) never breaks the search', async () => {
  const store = fakeStore({ getSearch: () => Promise.reject(new Error('db')), putSearch: () => Promise.reject(new Error('db')) });
  const r = await call({ action: 'search', q: 'rice' }, { store, route: () => ok({ foods: [usdaFood()] }) });
  assertEquals(r.res.status, 200);
  assertEquals(r.json.hits.length, 1);
});

Deno.test('rate limit: over the quota is 429 food_search_busy and nothing is fetched', async () => {
  for (const body of [{ action: 'search', q: 'rice' }, { action: 'open', fdcId: 1 }, { action: 'barcode', code: '12345678' }]) {
    const r = await call(body, { store: fakeStore({ quota: false }) });
    assertEquals(r.res.status, 429);
    assertEquals(r.json, { error: 'food_search_busy' });
    assertEquals(r.net.seen.length, 0);
  }
});

Deno.test('rate limit: a failing quota check refuses (503) instead of calling out unmetered', async () => {
  const r = await call({ action: 'search', q: 'rice' }, { store: fakeStore({ takeQuota: () => Promise.reject(new Error('db')) }) });
  assertEquals(r.res.status, 503);
  assertEquals(r.net.seen.length, 0);
});

Deno.test('no FDC_API_KEY: search and open are 503 not_configured, barcode still uses Open Food Facts', async () => {
  assertEquals((await call({ action: 'search', q: 'rice' }, { key: null })).json, { error: 'not_configured' });
  assertEquals((await call({ action: 'open', fdcId: 1 }, { key: null })).res.status, 503);
  const r = await call({ action: 'barcode', code: '12345678' }, { key: null, route: () => ok(offBody()) });
  assertEquals(r.res.status, 200);
});

Deno.test('open: fetches, caches and returns the version id', async () => {
  const r = await call({ action: 'open', fdcId: 171077 }, { route: () => ok(usdaFood()) });
  assertEquals(r.res.status, 200);
  assertEquals(r.json.food.version_id, 'ver-1');
  assertEquals(r.json.food.source, 'usda');
  assertEquals(r.json.food.snapshot.per100g.kcal, 120);
  assertEquals(r.json.food.snapshot.servings, [{ label: '1 breast', grams: 174 }]);
  const p = r.store.calls.cache[0] as Record<string, unknown>;
  // USDA gives no saturated fat here: stored and answered as unknown, not 0.
  assertEquals([p.kind, p.source_id, p.kcal, p.sat_fat], ['usda', '171077', 120, null]);
  assertEquals(r.json.food.snapshot.per100g.satFat, null);
});

Deno.test('open: a fresh cached food costs no quota and no fetch', async () => {
  const snap: FoodSnapshot = { name: 'X', brand: null, source: 'usda', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  const store = fakeStore({ cached: { versionId: 'v9', fetchedAt: '2026-12-01T00:00:00Z', snapshot: snap } });
  const r = await call({ action: 'open', fdcId: 5 }, { store, route: () => { throw new Error('should not fetch'); } });
  assertEquals(r.json.food.version_id, 'v9');
  assertEquals(r.net.seen.length, 0);
  assertEquals(store.calls.quota.length, 0);
});

Deno.test('open: a stale cached food is served when USDA is down; the id in the answer must match', async () => {
  const snap: FoodSnapshot = { name: 'Old', brand: null, source: 'usda', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  const stale = { versionId: 'v8', fetchedAt: '2020-01-01T00:00:00Z', snapshot: snap };
  const down = await call({ action: 'open', fdcId: 5 }, { store: fakeStore({ cached: stale }), route: () => new Response('x', { status: 503 }) });
  assertEquals([down.res.status, down.json.food.version_id], [200, 'v8']);
  const wrong = await call({ action: 'open', fdcId: 5 }, { route: () => ok(usdaFood(6)) });
  assertEquals(wrong.res.status, 502);
});

Deno.test('upstream failures are 502 and leak nothing: 500, 429, bad json, wrong shape, timeout, network error', async () => {
  const routes: Route[] = [
    () => new Response('boom', { status: 500 }),
    () => new Response('slow down', { status: 429 }),
    () => new Response('<html>', { status: 200 }),
    () => ok({ foods: 'nope' }),
    () => { throw new TypeError('network'); },
  ];
  for (const route of routes) {
    const r = await call({ action: 'open', fdcId: 7 }, { route });
    assertEquals(r.res.status, 502);
    assertEquals(r.json, { error: 'upstream_unavailable' });
  }
});

Deno.test('upstream: a request that outlives the timeout is aborted and answers 502', async () => {
  const store = fakeStore();
  const handler = createHandler({
    store: store.store, fdcApiKey: 'k', now: () => NOW, timeoutMs: 20,
    fetch: ((_u: string, init?: RequestInit) =>
      new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('t', 'TimeoutError'))))) as unknown as typeof fetch,
  });
  const res = await handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer good' }, body: JSON.stringify({ action: 'open', fdcId: 7 }) }));
  assertEquals(res.status, 502);
});

Deno.test('upstream: an oversized response is refused (declared and streamed)', async () => {
  const declared = await call({ action: 'open', fdcId: 7 }, { route: () => new Response('{}', { status: 200, headers: { 'content-length': String(MAX_UPSTREAM_BYTES + 1) } }) });
  assertEquals(declared.res.status, 502);
  const big = '{"a":"' + 'x'.repeat(MAX_UPSTREAM_BYTES + 10) + '"}';
  const streamed = await call({ action: 'open', fdcId: 7 }, { route: () => new Response(big, { status: 200 }) });
  assertEquals(streamed.res.status, 502);
});

Deno.test('upstream: out-of-range numbers never reach the cache', async () => {
  const bad = { ...usdaFood(), foodNutrients: [{ nutrient: { id: 1008, unitName: 'kcal' }, amount: 99999 }] };
  const r = await call({ action: 'open', fdcId: 171077 }, { route: () => ok(bad) });
  assertEquals(r.res.status, 502);
  assertEquals(r.store.calls.cache.length, 0);
  const kj = { ...usdaFood(), foodNutrients: [{ nutrient: { id: 1008, unitName: 'kJ' }, amount: 500 }] };
  assertEquals((await call({ action: 'open', fdcId: 171077 }, { route: () => ok(kj) })).res.status, 502);
});

Deno.test('cache failure is 502 cache_failed', async () => {
  const r = await call({ action: 'open', fdcId: 171077 }, { route: () => ok(usdaFood()), store: fakeStore({ cache: () => Promise.reject(new Error('db')) }) });
  assertEquals([r.res.status, r.json], [502, { error: 'cache_failed' }]);
});

Deno.test('barcode: Open Food Facts hit is cached with attribution and a fixed host', async () => {
  const r = await call({ action: 'barcode', code: '8901234567890' }, { route: () => ok(offBody()) });
  assertEquals(r.res.status, 200);
  assertEquals(r.json.food.source, 'off');
  assertEquals(r.json.food.attribution, 'Data from Open Food Facts');
  assertEquals(r.json.food.snapshot.brand, 'Acme');
  assertEquals(r.json.food.snapshot.per100g.sodium, 50);
  assertEquals(r.json.food.snapshot.servings, [{ label: '40 g', grams: 40 }]);
  const u = new URL(r.net.seen[0].url);
  assertEquals([u.origin, u.pathname], ['https://world.openfoodfacts.org', '/api/v2/product/8901234567890']);
  assertEquals(r.net.seen[0].headers.get('user-agent'), 'Sovafit/1.0 (support@sovafit.app)');
  assertEquals(r.store.calls.quota, ['off']);
});

const checkedMark = { result: { hits: [], total: 0 }, fetchedAt: new Date(NOW - 86_400_000).toISOString() };

Deno.test('barcode: cached food answers without any call', async () => {
  const snap: FoodSnapshot = { name: 'C', brand: null, source: 'off', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  const store = fakeStore({ cached: { versionId: 'v7', fetchedAt: '2026-12-10T00:00:00Z', snapshot: snap }, searchCached: checkedMark });
  const r = await call({ action: 'barcode', code: '12345678' }, { store, route: () => { throw new Error('no fetch'); } });
  assertEquals([r.json.food.version_id, r.net.seen.length, store.calls.quota.length], ['v7', 0, 0]);
});

Deno.test('barcode: not in Open Food Facts falls back to USDA Branded (leading zeros ignored), else 404', async () => {
  const branded = { ...usdaFood(999), gtinUpc: '000012345678', brandOwner: 'Acme Foods', servingSize: 30, servingSizeUnit: 'g', householdServingFullText: '1 bar' };
  const route: Route = (u) => (u.includes('openfoodfacts') ? ok({ status: 0 }) : ok({ foods: [branded] }));
  const r = await call({ action: 'barcode', code: '12345678' }, { route });
  assertEquals(r.res.status, 200);
  assertEquals([r.json.food.source, r.json.food.source_id], ['usda', '999']);
  assertEquals(r.json.food.attribution, undefined);
  assertEquals(r.store.calls.quota, ['off', 'fdc']);
  const usda = r.net.seen[1];
  assertEquals([usda.method, usda.url], ['POST', 'https://api.nal.usda.gov/fdc/v1/foods/search']);
  assertEquals(sentBody(usda), { query: '12345678', dataType: ['Branded'], pageSize: 5 });
  const none = await call({ action: 'barcode', code: '99999999' }, { route });
  assertEquals([none.res.status, none.json], [404, { error: 'not_found' }]);
  const noKey = await call({ action: 'barcode', code: '99999999' }, { route, key: null });
  assertEquals(noKey.res.status, 404);
});

Deno.test('barcode: Open Food Facts 404 and failures both fall back; USDA down too is 502', async () => {
  const miss = await call({ action: 'barcode', code: '12345678' }, { route: (u) => (u.includes('openfoodfacts') ? new Response('{}', { status: 404 }) : ok({ foods: [] })) });
  assertEquals(miss.res.status, 404);
  const down = await call({ action: 'barcode', code: '12345678' }, { route: () => new Response('x', { status: 500 }) });
  assertEquals(down.res.status, 502);
});

Deno.test('barcode: Open Food Facts rate limit stops the lookup (no USDA fallback)', async () => {
  let n = 0;
  const store = fakeStore({ takeQuota: (_u, up) => Promise.resolve(((n++, up !== 'off'))) });
  const r = await call({ action: 'barcode', code: '12345678' }, { store });
  assertEquals(r.res.status, 429);
});

function captureLog() {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void lines.push(a.join(' '));
  return { lines, restore: () => (console.log = orig) };
}

Deno.test('upstream retry: a 429 or 5xx once, then the second answer is used; the quota is taken once', async () => {
  for (const bad of [429, 500, 503]) {
    let n = 0;
    const store = fakeStore();
    const log = captureLog();
    try {
      const r = await call({ action: 'search', q: 'rice' }, { store, route: () => (++n === 1 ? new Response('x', { status: bad }) : ok({ foods: [usdaFood()] })) });
      assertEquals(r.res.status, 200);
      assertEquals(r.net.seen.length, 2);
      assertEquals(store.calls.quota, ['fdc']);
      assertEquals(log.lines, [`food-search upstream status=${bad}`]);
    } finally {
      log.restore();
    }
  }
});

Deno.test('upstream retry: only once; two failures are 502 and each is logged without the query, user or key', async () => {
  const log = captureLog();
  try {
    const r = await call({ action: 'search', q: 'secretfood' }, { route: () => new Response('x', { status: 503 }) });
    assertEquals(r.res.status, 502);
    assertEquals(r.net.seen.length, 2);
    assertEquals(log.lines, ['food-search upstream status=503', 'food-search upstream status=503']);
    const all = log.lines.join(' ');
    assert(!all.includes('secretfood') && !all.includes(USER) && !all.includes('test-key'));
  } finally {
    log.restore();
  }
});

Deno.test('upstream retry: a timeout is retried once and logged as a timeout', async () => {
  let n = 0;
  const log = captureLog();
  try {
    const r = await call({ action: 'search', q: 'rice' }, {
      route: () => (++n === 1 ? Promise.reject(new DOMException('timed out', 'TimeoutError')) : ok({ foods: [usdaFood()] })),
    });
    assertEquals(r.res.status, 200);
    assertEquals(r.net.seen.length, 2);
    assertEquals(log.lines, ['food-search upstream reason=timeout']);
  } finally {
    log.restore();
  }
});

Deno.test('upstream retry: a JSON 400, 404 or bad body is not retried', async () => {
  const log = captureLog();
  try {
    const r = await call({ action: 'search', q: 'rice' }, { route: badJson });
    assertEquals(r.res.status, 200);
    assertEquals(r.net.seen.length, 1);
    assertEquals(log.lines, ['food-search upstream status=400 kind=json']);
    const o = await call({ action: 'open', fdcId: 5 }, { route: badJson });
    assertEquals(o.res.status, 502);
    assertEquals(o.net.seen.length, 1);
  } finally {
    log.restore();
  }
});

Deno.test('search: USDA refusing the term (400) is an empty list, not 502; nothing cached; never the query in the log', async () => {
  const log = captureLog();
  try {
    const store = fakeStore();
    const r = await call({ action: 'search', q: 'secretfood' }, { store, route: badJson });
    assertEquals(r.res.status, 200);
    assertEquals(r.json, { hits: [], total: 0 });
    assertEquals(store.calls.searchPut.length, 0);
    assertEquals(log.lines, ['food-search upstream status=400 kind=json']);
    assert(!log.lines.join(' ').includes('secretfood'));
  } finally {
    log.restore();
  }
  // A stale cached copy still answers first.
  const stale = fakeStore({ searchCached: { result: HITS, fetchedAt: ago(120) } });
  const s = await call({ action: 'search', q: 'rice' }, { store: stale, route: badJson });
  assertEquals([s.res.status, s.json], [200, HITS]);
});

Deno.test('search: a 400 HTML page is a passing failure: retried once (one quota), then 502, never an empty list', async () => {
  const log = captureLog();
  try {
    let n = 0;
    const store = fakeStore();
    const once = await call({ action: 'search', q: 'secretfood' }, { store, route: () => (++n === 1 ? badHtml() : ok({ foods: [usdaFood()] })) });
    assertEquals(once.res.status, 200);
    assertEquals(once.json.hits.length, 1);
    assertEquals(once.net.seen.length, 2);
    assertEquals(store.calls.quota, ['fdc']);
    assertEquals(log.lines, ['food-search upstream status=400 kind=html']);
    log.lines.length = 0;
    const twice = await call({ action: 'search', q: 'secretfood' }, { route: badHtml });
    assertEquals([twice.res.status, twice.json], [502, { error: 'upstream_unavailable' }]);
    assertEquals(twice.net.seen.length, 2);
    assertEquals(log.lines, ['food-search upstream status=400 kind=html', 'food-search upstream status=400 kind=html']);
    // A 400 that is not JSON (plain text too) counts as the passing kind.
    log.lines.length = 0;
    const text = await call({ action: 'search', q: 'secretfood' }, { route: () => new Response('x', { status: 400 }) });
    assertEquals([text.res.status, text.net.seen.length], [502, 2]);
    assert(!log.lines.join(' ').includes('secretfood'));
  } finally {
    log.restore();
  }
  // With a stale copy: no retry, the copy answers.
  const stale = fakeStore({ searchCached: { result: HITS, fetchedAt: ago(120) } });
  const s = await call({ action: 'search', q: 'rice' }, { store: stale, route: badHtml });
  assertEquals([s.res.status, s.json, s.net.seen.length], [200, HITS, 1]);
});

Deno.test('search: USDA operators are sent as plain words (an unmatched bracket typed mid-word cannot reach USDA)', async () => {
  const store = fakeStore();
  const r = await call({ action: 'search', q: 'Kadhi (no' }, { store, route: () => ok({ foods: [usdaFood()] }) });
  assertEquals(r.res.status, 200);
  assertEquals(sentBody(r.net.seen[0]).query, 'kadhi no');
  assertEquals(store.calls.searchGet, ['kadhi no|1']);
  assertEquals((store.calls.searchPut[0] as { q: string }).q, 'kadhi no');
});

Deno.test('search: a term with under 2 characters left after cleaning is an empty list with no quota, fetch or cache', async () => {
  for (const q of ['((', '"*', 'a(', '( )']) {
    const store = fakeStore();
    const r = await call({ action: 'search', q }, { store });
    assertEquals([r.res.status, r.json], [200, { hits: [], total: 0 }], q);
    assertEquals([r.net.seen.length, store.calls.quota.length, store.calls.searchGet.length, store.calls.searchPut.length], [0, 0, 0, 0], q);
  }
});

Deno.test('search asks USDA for 12 results', async () => {
  const r = await call({ action: 'search', q: 'rice' }, { route: () => ok({ foods: [] }) });
  assertEquals(sentBody(r.net.seen[0]).pageSize, 12);
});

/** A clock that moves forward by `ms` each time the fake upstream is called (the call "took" that long). */
function slowUpstream(ms: number, status: number) {
  let t = 0;
  return { now: () => NOW + t, route: () => { t += ms; return new Response('x', { status }); }, elapsed: () => t };
}

Deno.test('time budget: a retry starts only while at least 2 s of the 8 s remain', async () => {
  const early = slowUpstream(3500, 503); // 4.5 s left after the first failure: retry
  const a = await call({ action: 'search', q: 'rice' }, { now: early.now, route: early.route });
  assertEquals(a.net.seen.length, 2);
  assertEquals(a.res.status, 502);
  const late = slowUpstream(6500, 503); // 1.5 s left: no retry
  const b = await call({ action: 'search', q: 'rice' }, { now: late.now, route: late.route });
  assertEquals(b.net.seen.length, 1);
  assertEquals(b.res.status, 502);  // The 400 HTML page follows the same budget.
  const html = slowUpstream(6500, 400);
  const c = await call({ action: 'search', q: 'rice' }, { now: html.now, route: html.route });
  assertEquals([c.net.seen.length, c.res.status], [1, 502]);
});

Deno.test('time budget: a stale copy is served right after the first failed attempt, no retry', async () => {
  const store = fakeStore({ searchCached: { result: HITS, fetchedAt: ago(120) } });
  const r = await call({ action: 'search', q: 'rice' }, { store, route: () => new Response('x', { status: 503 }) });
  assertEquals(r.net.seen.length, 1);
  assertEquals(r.json, HITS);
  const open = await call({ action: 'open', fdcId: 5 }, { store: fakeStore({ cached: { versionId: 'v', fetchedAt: ago(400), snapshot: { name: 'x' } as FoodSnapshot } }), route: () => new Response('x', { status: 503 }) });
  assertEquals(open.net.seen.length, 1);
  assertEquals(open.res.status, 200);
});

Deno.test('time budget: a barcode (Open Food Facts then USDA) shares one budget and never retries past it', async () => {
  const slow = slowUpstream(6500, 503);
  const r = await call({ action: 'barcode', code: '12345678' }, { now: slow.now, route: slow.route });
  // OFF fails at 6.5 s (no retry, 1.5 s left), USDA gets one attempt only, then 502.
  assertEquals(r.net.seen.length, 2);
  assertEquals(r.res.status, 502);
});

const brandedBody = () => ({ foods: [{ ...usdaFood(999), gtinUpc: '012345678905', brandOwner: 'Acme Foods', servingSize: 30, servingSizeUnit: 'g', householdServingFullText: '1 bar' }] });
const offMiss: Route = (u) => (u.includes('openfoodfacts') ? ok({ status: 0 }) : ok(brandedBody()));

Deno.test('barcode: a USDA-fallback barcode is remembered, so the rescan is a cache hit with no upstream call', async () => {
  const first = await call({ action: 'barcode', code: '012345678905' }, { route: offMiss });
  assertEquals(first.res.status, 200);
  const put = first.store.calls.searchPut[0] as { q: string; result: { hits: { fdc_id: string }[] } };
  assertEquals([put.q, put.result.hits[0].fdc_id], ['barcode:0012345678905', '999']);
  const snap = (first.store.calls.cache[0] as { snapshot?: FoodSnapshot }).snapshot as FoodSnapshot;
  const again = fakeStore({
    searchCached: { result: put.result as never, fetchedAt: new Date(NOW).toISOString() },
    cached: { versionId: 'v-usda', fetchedAt: new Date(NOW).toISOString(), snapshot: snap ?? ({} as FoodSnapshot) },
  });
  // findCached answers every kind with `cached`, so the Open Food Facts lookup would answer first: make it miss for 'off'.
  const store = { ...again.store, findCached: (k: 'usda' | 'off', id: string) => (k === 'off' ? Promise.resolve(null) : again.store.findCached(k, id)) };
  const r = await call({ action: 'barcode', code: '012345678905' }, { store: { store, calls: again.calls }, route: () => { throw new Error('no fetch'); } });
  assertEquals([r.res.status, r.json.food.source, r.json.food.version_id, r.net.seen.length], [200, 'usda', 'v-usda', 0]);
});

Deno.test('barcode: nobody knows it is remembered for 6 hours (404, no upstream), then asked again', async () => {
  const miss = await call({ action: 'barcode', code: '99999999' }, { route: () => ok({ status: 0, foods: [] }) });
  assertEquals(miss.res.status, 404);
  assertEquals((miss.store.calls.searchPut[0] as { q: string }).q, 'barcode:0000099999999');
  const empty = { hits: [], total: 0 };
  const recent = await call({ action: 'barcode', code: '99999999' }, { store: fakeStore({ searchCached: { result: empty, fetchedAt: new Date(NOW - 3 * 3_600_000).toISOString() } }), route: () => { throw new Error('no fetch'); } });
  assertEquals([recent.res.status, recent.net.seen.length], [404, 0]);
  const old = await call({ action: 'barcode', code: '99999999' }, { store: fakeStore({ searchCached: { result: empty, fetchedAt: new Date(NOW - 7 * 3_600_000).toISOString() } }), route: () => ok({ status: 0, foods: [] }) });
  assertEquals([old.res.status, old.net.seen.length > 0], [404, true]);
});

Deno.test('barcode: UPC-A and EAN-13 are one key (12 digits and the same with a leading 0)', async () => {
  const a = await call({ action: 'barcode', code: '012345678905' }, { route: offMiss });
  const b = await call({ action: 'barcode', code: '0012345678905' }, { route: offMiss });
  assertEquals((a.store.calls.searchPut[0] as { q: string }).q, (b.store.calls.searchPut[0] as { q: string }).q);
});

Deno.test('barcode: a broken USDA answer is 502 and is not remembered as unknown', async () => {
  const r = await call({ action: 'barcode', code: '99999999' }, { route: (u) => (u.includes('openfoodfacts') ? ok({ status: 0 }) : ok({})) });
  assertEquals([r.res.status, r.store.calls.searchPut.length], [502, 0]);
});

// Barcode memory (the search cache): a lookup is remembered only when Open Food Facts really answered it has no usable product.
const branded = () => ({ ...usdaFood(999), gtinUpc: '8901234567890', brandOwner: 'Acme Foods', servingSize: 30, servingSizeUnit: 'g', householdServingFullText: '1 bar' });
const offBarcode = (off: () => Response | Promise<Response>, usda: () => Response | Promise<Response>): Route => (u) => (u.includes('openfoodfacts') ? off() : usda());
// Not a US code: US codes ask USDA first (tested below).
const CODE = '8901234567890';

Deno.test('barcode memory: Open Food Facts failing for a moment (503, timeout, 429, bad body, {}) stores nothing, even with USDA answering', async () => {
  const offs: (() => Response)[] = [
    () => new Response('x', { status: 503 }),
    () => { throw new DOMException('t', 'TimeoutError'); },
    () => new Response('x', { status: 429 }),
    () => new Response('not json', { status: 200 }),
    () => ok({}),
  ];
  for (const off of offs) {
    const empty = await call({ action: 'barcode', code: CODE }, { route: offBarcode(off, () => ok({ foods: [] })) });
    assertEquals([empty.res.status, empty.store.calls.searchPut.length], [404, 0]);
    const match = await call({ action: 'barcode', code: CODE }, { route: offBarcode(off, () => ok({ foods: [branded()] })) });
    assertEquals([match.res.status, match.json.food.source, match.store.calls.searchPut.length], [200, 'usda', 0]);
  }
});

Deno.test('barcode memory: Open Food Facts answering "not here" (404, status 0, unusable product) stores the USDA result or the miss', async () => {
  const offs: (() => Response)[] = [() => new Response('{}', { status: 404 }), () => ok({ status: 0 }), () => ok({ status: 1, product: {} })];
  for (const off of offs) {
    const miss = await call({ action: 'barcode', code: CODE }, { route: offBarcode(off, () => ok({ foods: [] })) });
    assertEquals([miss.res.status, miss.store.calls.searchPut.length], [404, 1]);
    const hit = await call({ action: 'barcode', code: CODE }, { route: offBarcode(off, () => ok({ foods: [branded()] })) });
    assertEquals([hit.res.status, hit.store.calls.searchPut.length], [200, 1]);
  }
});

Deno.test('barcode memory: a USDA 400, 429 or timeout on the barcode path stores nothing', async () => {
  const usdas: (() => Response)[] = [
    () => new Response('{}', { status: 400, headers: { 'content-type': 'application/json' } }),
    () => new Response('x', { status: 429 }),
    () => { throw new DOMException('t', 'TimeoutError'); },
  ];
  for (const usda of usdas) {
    const r = await call({ action: 'barcode', code: CODE }, { route: offBarcode(() => ok({ status: 0 }), usda) });
    assertEquals(r.store.calls.searchPut.length, 0);
    assertEquals(r.res.status, 502);
  }
});

Deno.test('barcode: a busy quota serves the stale Open Food Facts copy', async () => {
  const snap: FoodSnapshot = { name: 'C', brand: null, source: 'off', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  const store = fakeStore({ cached: { versionId: 'v9', fetchedAt: '2020-01-01T00:00:00Z', snapshot: snap }, quota: false });
  const r = await call({ action: 'barcode', code: '12345678' }, { store, route: () => { throw new Error('no fetch'); } });
  assertEquals([r.res.status, r.json.food.version_id], [200, 'v9']);
});

Deno.test('search cache: an old EMPTY saved answer does not stand in for a USDA failure (502, not "nothing")', async () => {
  const down = () => new Response('', { status: 500 });
  const store = fakeStore({ searchCached: { result: { hits: [], total: 0 }, fetchedAt: ago(10) } });
  const r = await call({ action: 'search', q: 'rice' }, { store, route: down });
  assertEquals([r.res.status, r.json], [502, { error: 'upstream_unavailable' }]);
  const busy = await call({ action: 'search', q: 'rice' }, { store: fakeStore({ quota: false, searchCached: { result: { hits: [], total: 0 }, fetchedAt: ago(10) } }) });
  assertEquals(busy.res.status, 429);
});

Deno.test('search cache: an old empty saved answer cannot answer, so the one retry still runs (503 then 200 = 200, 2 calls)', async () => {
  let n = 0;
  const store = fakeStore({ searchCached: { result: { hits: [], total: 0 }, fetchedAt: ago(10) } });
  const r = await call({ action: 'search', q: 'rice' }, { store, route: () => (++n === 1 ? new Response('x', { status: 503 }) : ok({ foods: [usdaFood()] })) });
  assertEquals([r.res.status, r.net.seen.length], [200, 2]);
});

Deno.test('barcode: Open Food Facts answering {} with a stale copy returns the copy, not 404', async () => {
  const snap: FoodSnapshot = { name: 'C', brand: null, source: 'off', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  const store = fakeStore({ cached: { versionId: 'v9', fetchedAt: '2020-01-01T00:00:00Z', snapshot: snap } });
  const r = await call({ action: 'barcode', code: CODE }, { store, route: offBarcode(() => ok({}), () => ok({ foods: [] })) });
  assertEquals([r.res.status, r.json.food.version_id, r.store.calls.searchPut.length], [200, 'v9', 0]);
});

Deno.test('search cache: an empty answer is trusted 7 days, a real one 90', async () => {
  const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
  const route: Route = () => ok({ foods: [usdaFood(1)] });
  const emptyOld = await call({ action: 'search', q: 'rice' }, { store: fakeStore({ searchCached: { result: { hits: [], total: 0 }, fetchedAt: ago(10) } }), route });
  assertEquals(emptyOld.net.seen.length, 1);
  const emptyNew = await call({ action: 'search', q: 'rice' }, { store: fakeStore({ searchCached: { result: { hits: [], total: 0 }, fetchedAt: ago(3) } }), route });
  assertEquals(emptyNew.net.seen.length, 0);
  const realOld = await call({ action: 'search', q: 'rice' }, { store: fakeStore({ searchCached: { result: { hits: [{ fdc_id: '1', name: 'Rice', brand: null, kcal: 1, protein: 0, carbs: 0, fat: 0 }], total: 1 }, fetchedAt: ago(60) } }), route });
  assertEquals(realOld.net.seen.length, 0);
});

// A self-contradicting Open Food Facts entry (energy in kJ and in kcal disagree) and US barcodes.
const wrongOff = () => ({
  status: 1,
  product: { product_name: 'Syrup', serving_size: '2 tbsp (30ml)', serving_quantity: 30, nutriments: { 'energy-kcal_100g': 10, 'energy-kj_100g': 123.3, carbohydrates_100g: 3 } },
});
const usdaOf = (code: string) => () => ok({ foods: [{ ...usdaFood(999), gtinUpc: code, brandOwner: 'Acme Foods', servingSize: 30, servingSizeUnit: 'g' }] });
const noUsda = () => ok({ foods: [] });
const puts = (r: { store: ReturnType<typeof fakeStore> }) => (r.store.calls.searchPut as { q: string }[]).map((p) => p.q);
const oldCopy = () => {
  const snap: FoodSnapshot = { name: 'Syrup', brand: null, source: 'off', per100g: { kcal: 10, protein: 0, carbs: 3, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] };
  return { versionId: 'v-old', fetchedAt: new Date(NOW - 86_400_000).toISOString(), snapshot: snap };
};
const offOnly = (k: 'usda' | 'off') => Promise.resolve(k === 'off' ? oldCopy() : null);

Deno.test('barcode: a self-contradicting Open Food Facts entry gives way to USDA', async () => {
  const r = await call({ action: 'barcode', code: CODE }, { route: offBarcode(() => ok(wrongOff()), usdaOf(CODE)) });
  assertEquals([r.res.status, r.json.food.source, puts(r)], [200, 'usda', [`barcode:${CODE}`]]);
});

Deno.test('barcode: a self-contradicting entry still answers when USDA does not know the code, and is not asked about again', async () => {
  const r = await call({ action: 'barcode', code: CODE }, { route: offBarcode(() => ok(wrongOff()), noUsda) });
  assertEquals([r.res.status, r.json.food.source, puts(r)], [200, 'off', [`checked:${CODE}`]]);
  const down = await call({ action: 'barcode', code: CODE }, { route: offBarcode(() => ok(wrongOff()), () => new Response('x', { status: 500 })) });
  assertEquals([down.res.status, down.json.food.source, puts(down)], [200, 'off', []]);
});

Deno.test('barcode: a US code asks USDA first', async () => {
  const r = await call({ action: 'barcode', code: '053900000328' }, { route: offBarcode(() => ok(offBody()), usdaOf('053900000328')) });
  assertEquals([r.res.status, r.json.food.source, r.net.seen.length, puts(r)], [200, 'usda', 1, ['barcode:0053900000328']]);
});

Deno.test('barcode: a US code USDA does not have comes from Open Food Facts; if USDA failed it is asked again next time', async () => {
  const none = await call({ action: 'barcode', code: '053900000328' }, { route: offBarcode(() => ok(offBody()), noUsda) });
  assertEquals([none.res.status, none.json.food.source, none.net.seen.length, puts(none)], [200, 'off', 2, ['checked:0053900000328']]);
  const down = await call({ action: 'barcode', code: '053900000328' }, { route: offBarcode(() => ok(offBody()), () => new Response('x', { status: 500 })) });
  assertEquals([down.res.status, down.json.food.source, puts(down)], [200, 'off', []]);
});

Deno.test('barcode: a copy saved before the checks is looked up again, once', async () => {
  const again = await call({ action: 'barcode', code: '053900000328' }, { store: fakeStore({ findCached: offOnly }), route: offBarcode(() => ok(wrongOff()), usdaOf('053900000328')) });
  assertEquals([again.res.status, again.json.food.source], [200, 'usda']);
  const checked = await call({ action: 'barcode', code: '053900000328' }, {
    store: fakeStore({ findCached: offOnly, getSearch: (q) => Promise.resolve(q.startsWith('checked:') ? checkedMark : null) }),
    route: () => { throw new Error('no fetch'); },
  });
  assertEquals([checked.json.food.version_id, checked.net.seen.length], ['v-old', 0]);
});

Deno.test('barcode: looking a recent copy over again never turns it into "not found"', async () => {
  const gone = offBarcode(() => ok({ status: 0 }), noUsda);
  const r = await call({ action: 'barcode', code: CODE }, { store: fakeStore({ findCached: offOnly }), route: gone });
  assertEquals([r.res.status, r.json.food.version_id], [200, 'v-old']);
});
