# food-search Edge Function (N2)

Food search for the phone and the coach web: USDA FoodData Central (search, open one food) and Open Food Facts (barcode),
cached in our database. Plan: `~/sovafit-ops/plans/nutrition/n2-plan.md`. Cost: $0 (both providers are free).

## Actions (POST JSON, signed-in user's JWT, `verify_jwt = true`)
- `{action:'search', q (2-60 chars), page?}` → USDA search, trimmed to ~100 bytes a hit. Page 1 is stored for everyone by normalised term (no user id) (`put_food_search_cache`): 90 days, or 7 days when the list is empty. A USDA 400 (refused term), 429, timeout or broken body is never stored.
- `{action:'open', fdcId}` → one USDA food, cached through `cache_external_food`, returns `version_id`.
- `{action:'barcode', code (8-14 digits)}` → cache, then Open Food Facts, then USDA Branded by GTIN.
  A US code (UPC-A) asks USDA Branded first, and so does an Open Food Facts entry whose own numbers disagree (kJ against
  kcal, or far more energy in the macros than it states); Open Food Facts answers when USDA does not have the code or
  cannot be asked. A saved Open Food Facts copy answers without a call once it has had these checks (`checked:<code>`
  in the search cache, 90 days); an older copy is looked up once more on its next scan. Saved meals keep their numbers.
  A barcode that Open Food Facts answered "not here" (404, status 0, unusable product) is remembered: the USDA food it found (until that food is stale) or "not found" for 6 h. If Open Food Facts merely failed (timeout, 5xx, 429, bad body, `{}`), a non-US code's USDA answer is shown but not remembered. Open Food Facts results
  carry `attribution: "Data from Open Food Facts"` (ODbL: show it on barcode results and in About).
- Errors: 400 `invalid_request`, 401, 404 `not_found`, 413, 429 `food_search_busy`, 502 `upstream_unavailable` / `cache_failed`,
  503 `not_configured` / `quota_unavailable`.

## Secret and deploy order
1. Get a free USDA key (sign up with the Sovafit Technologies support email, never a personal one). One key per environment.
2. `supabase secrets set FDC_API_KEY=<key> --project-ref <ref>` (staging, then production). Never commit it; locally put it in
   `supabase/functions/.env` (git-ignored). Without it `search`/`open` answer 503 and the barcode path skips the USDA fallback.
3. Deploy order: migration `20261212200000_n2_food_db.sql` (PR 2), then `20261212300000_food_search_quota.sql`, then the function.

## Limits (`public.take_food_search_quota`, counted just before an outside call; cache hits never count)
Per user 30 a minute and 400 a day; all users together USDA 900 an hour (key limit 1,000) and Open Food Facts 80 a minute
(their limit 100). Over a limit the phone shows cached/local results, custom food and quick macros.
Cached foods are fetched again after 365 days (USDA) or 90 days (Open Food Facts); the cached copy still answers if the provider is down.

## Privacy and safety
- Only the search term, FDC id or barcode leaves for USDA / Open Food Facts (fixed hosts, no user-supplied URLs, no redirects,
  5 s timeout, 1 MB response cap). The USDA key travels in a header; the user id never leaves. Open Food Facts gets
  `User-Agent: Sovafit/1.0 (support@sovafit.app)`.
- Queries, barcodes and user ids are never logged. Open Food Facts images are not shown or fetched.
