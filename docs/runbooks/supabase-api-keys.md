# Moving to Supabase's new API keys

Project `vfjnnofocxbpnhwpvkva` (staging, today the live project). Goal: stop using the legacy JWT keys (`anon`,
`service_role`) and use the new **publishable** (`sb_publishable_…`) and **secret** (`sb_secret_…`) keys, then switch
the legacy keys off. Switching them off also ends any access the previous owner may still have through a copied
`service_role` key. Nobody gets signed out at any step, and every step can be undone.

**Deadline.** Supabase says the legacy keys stop working at the end of 2026 or early 2027 (its docs give both, with no
exact day). Phone builds 14–16 have the legacy anon key built in, so build 17 (publishable key) has to reach everyone
before then.

**Don't rotate the JWT secret** (Settings -> JWT Keys -> "legacy JWT secret"). That would sign everyone out and break
every phone build. The new keys don't need it.

## How the code chooses a key

Each place reads the new key first. If that is unset or empty, it falls back to the legacy key, so setting the new
secrets is the whole switch. The choice is made in `packages/shared/src/supabase-keys.ts`, which also refuses a
secret or `service_role` key in public code, and a public key where a secret one belongs.

| Consumer | New (wins) | Legacy fallback | Who sets it |
|---|---|---|---|
| Coach web build (`apps/web`) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` <- GitHub `STAGING_SUPABASE_PUBLISHABLE_KEY` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` <- `STAGING_SUPABASE_ANON_KEY` | deploy workflow |
| Coach web Worker, sign-in security (`lib/coach-security/store.ts`) | Worker secret `SUPABASE_SECRET_KEY` <- GitHub `STAGING_SUPABASE_SECRET_KEY` (copied on every deploy) | Worker secret `SUPABASE_SERVICE_ROLE_KEY` (set by hand earlier) | deploy workflow |
| Admin site build (`apps/admin`) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | deploy workflow |
| Admin Worker, two-step and session checks (`lib/admin-security/store.ts`) | Worker secret `SUPABASE_SECRET_KEY` <- GitHub `STAGING_SUPABASE_SECRET_KEY` (copied on every deploy) | Worker secret `SUPABASE_SERVICE_ROLE_KEY` (set by hand, admin.md §1b) | deploy workflow |
| Edge Functions (`supabase/functions/_shared/keys.ts`) | `SUPABASE_SECRET_KEYS` / `SUPABASE_PUBLISHABLE_KEYS`, key `default` | `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_ANON_KEY` | **Supabase, automatically**, once the new keys exist |
| Seed job (`provision-coach`, `import-exercises`) | `SUPABASE_SECRET_KEY` <- `STAGING_SUPABASE_SECRET_KEY` | `SUPABASE_SERVICE_ROLE_KEY` | deploy workflow |
| Smoke test | `STAGING_SUPABASE_PUBLISHABLE_KEY` | `STAGING_SUPABASE_ANON_KEY` | deploy workflow |
| iPhone app (`apps/mobile`) | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`pnpm --filter mobile env:production`) | `EXPO_PUBLIC_SUPABASE_ANON_KEY` | built into each build |
| pg_cron -> `award-workout` / `send-push` | not affected: they send our own `x-award-secret` / `x-push-secret` headers, no Supabase key | | |
| Local stack, CI | `env:local` writes both; CI's e2e runs use the local publishable/secret keys | | |

PowerSync isn't used (the spec's offline layer was deferred), so there's nothing to change there.

**Edge Functions and `verify_jwt`.** The platform's `verify_jwt` check doesn't reliably understand the new keys. When
there is no session, supabase-js sends a publishable key only in the `apikey` header, with no `Authorization`.
- `accept-invite` is called by people who aren't signed in yet, so it now has `verify_jwt = false`. The invite token
  in the body was always the real proof; the anon key ships in every app, so it proved nothing.
- `send-invite`, `delete-account` and `admin-coach` stay `verify_jwt = true`. They are always called with the
  signed-in user's JWT, and they check it again in code (`auth.getUser`).
- `award-workout` and `send-push` already had `verify_jwt = false` and check their callers in code.

Other behaviour (Supabase docs, Nov 2026):
- Secret keys get HTTP 401 when sent from a browser (Supabase matches on the `User-Agent` header). That's fine for
  us: they're used only in Workers, Edge Functions and Node scripts.
- Realtime: connections with only a publishable key are cut after 24 hours. Ours are signed in (`setAuth` with the
  user's token), so this doesn't affect us.
- Storage and Auth behave as before. Users still get their own JWT, so RLS is unchanged.
- supabase-js 2.118 (what we use everywhere) supports the new keys.

## Phase 1: now (staging/live, nothing breaks)

Merge this PR first. Merging runs Deploy staging, which **redeploys the Edge Functions**. `accept-invite` then
switches to `verify_jwt = false`, which is harmless: today's phone builds send the anon key, and the function never
relied on it. Everything else stays on the legacy keys, because no new keys or secrets exist yet.

**The Edge Functions move first.** As soon as the keys are *created* in the dashboard (step 1), Supabase injects
`SUPABASE_SECRET_KEYS` / `SUPABASE_PUBLISHABLE_KEYS`. The functions, already deployed by the merge, then use the new
keys on their next start. That happens before any GitHub secret is set or anything is redeployed. This is fine,
because both key types work side by side, but check the Edge Function logs right after step 1.

### 1. Product owner: create the keys (dashboard, about 2 minutes)

1. Open https://supabase.com/dashboard/project/vfjnnofocxbpnhwpvkva/settings/api-keys
2. Choose the **Publishable and secret API keys** tab. If you see **Create new API keys**, click it. That creates a
   publishable key and a secret key, both named `default`, next to the old ones, which keep working.
   (If keys already exist, don't create more. Tell Claude what names they have.)
3. Leave the page open. For each key in turn, click the copy icon, then tell Claude "copied the publishable key" or
   "copied the secret key". **Don't paste either key into the chat.** The secret key's value is shown only after you
   click its eye or copy icon.

### 2. Claude: store the values straight from the clipboard (never printed)

After each "copied", Claude checks the prefix without printing the value, then stores it:

```bash
# Publishable key
pbpaste | grep -qE '^sb_publishable_[A-Za-z0-9_-]+$' && echo ok   # must print ok
pbpaste | tr -d '\n' | gh secret set STAGING_SUPABASE_PUBLISHABLE_KEY --env staging -R manishajain0824-sys/sovafit
# Same value in the Mac Keychain, so `pnpm --filter mobile env:production` finds it for build 17 (it's public anyway)
security add-generic-password -U -a "$USER" -s caltracker-supabase-staging-publishable-key -w "$(pbpaste | tr -d '\n')"

# Secret key
pbpaste | grep -qE '^sb_secret_[A-Za-z0-9_-]+$' && echo ok        # must print ok
pbpaste | tr -d '\n' | gh secret set STAGING_SUPABASE_SECRET_KEY --env staging -R manishajain0824-sys/sovafit
pbcopy < /dev/null                                                 # clear the clipboard
```

Nothing else has to be set by hand:
- **Cloudflare (web and admin Workers):** the deploy copies `STAGING_SUPABASE_SECRET_KEY` to the Worker secret
  `SUPABASE_SECRET_KEY` on both `caltracker-web-staging` and `caltracker-admin`.
- The new secrets go in the GitHub Environment `staging`, where the deploy, smoke and seed jobs read their secrets
  (environments.md).
- **Edge Functions:** Supabase adds `SUPABASE_SECRET_KEYS` / `SUPABASE_PUBLISHABLE_KEYS` itself. Check that they are
  listed (names only) with `supabase secrets list --project-ref vfjnnofocxbpnhwpvkva`, or in the dashboard under Edge
  Functions -> Secrets. You can't set `SUPABASE_*` names yourself.

### 3. Deploy

Production (after the split, docs/runbooks/environments.md): GitHub -> Actions -> **Deploy production** -> Run workflow (branch `main`), then Approve; or
`gh workflow run deploy-production.yml -R manishajain0824-sys/sovafit`. This rebuilds both sites with the
publishable key, sets the Worker secret and redeploys the Edge Functions.

### 4. Check

- [ ] The Deploy staging run is green, including **smoke**. The smoke test signs in through Supabase with the
      publishable key.
- [ ] The website bundle has the new key and no secret one:
      ```bash
      for js in $(curl -s https://coach.sovafit.app/sign-in | grep -oE '/_next/static/[^"]+\.js' | sort -u); do
        curl -s "https://coach.sovafit.app$js"; done | grep -oE 'sb_(publishable|secret)_' | sort | uniq -c
      ```
      Expect only `sb_publishable_` (a count of 1 or more) and no `sb_secret_`. Do the same for
      `https://admin.sovafit.app/sign-in`.
- [ ] Coach site: sign in with two-step, open a client, log a session. Sign-in security uses the secret key.
- [ ] Admin site: sign in, open a client, resend an invite (`send-invite`).
- [ ] Phone, current TestFlight build (legacy key): still signs in and syncs. This shows both key types work side by side.
- [ ] Invite yourself and join on the phone (`accept-invite`). Finish a workout and see the award (`award-workout`).
      A push arrives (`send-push`).
- [ ] Supabase -> Edge Functions -> each function -> Logs: no `Invalid JWT` or `401`/`500` spikes.

**Undo Phase 1:** delete the two GitHub secrets (`gh secret delete STAGING_SUPABASE_PUBLISHABLE_KEY --env staging` /
`STAGING_SUPABASE_SECRET_KEY`). Then remove the Worker secret with `wrangler secret delete SUPABASE_SECRET_KEY --name
caltracker-web-staging` (in `apps/web`) and `--name caltracker-admin` (in `apps/admin`), and redeploy. Everything falls back to the legacy keys. Edge Functions return to
the legacy keys only if the new keys are deleted in the dashboard. Don't do that while build 17 is out.

## Phase 2: phone build 17 ships with the publishable key

1. `pnpm --filter mobile env:production` reads the publishable key from the Keychain (step 2 above) and writes
   `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to `apps/mobile/.env.local`. It refuses `sb_secret_…` and `service_role`
   keys, and warns if it's given a legacy anon key.
2. Check before archiving: `grep -c '^EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_' apps/mobile/.env.local`
   prints `1`.
3. Set the build number to 17, archive, upload, and test as usual: sign in, log a workout, join from an invite while
   signed out, messages/live updates, photo upload. The storage key for the saved session doesn't depend on the API
   key, so updating from 16 keeps people signed in.
4. When TestFlight shows build 17 **approved** for the Client group, raise the gate (environments.md, "Releasing a phone
   build"):
   `update public.app_config set ios_latest_build = 17, ios_min_build = 17;`
   Builds 14–16 then show only the "get up to date" screen. They can still read that row because the legacy keys are
   still on.

## Phase 3: switch the legacy keys off

Only when **all** of these hold:
- [ ] `select ios_min_build from public.app_config;` returns 17 or more, **and it has been at least 7 days**. After
      the legacy keys are off, an old build can't read `app_config` and so can't show the update screen. It just
      fails. Give everyone time to open the app and update first.
- [ ] Phase 1 is done: the GitHub secrets `STAGING_SUPABASE_PUBLISHABLE_KEY` and `STAGING_SUPABASE_SECRET_KEY` are
      set, and the last deploy used them.
- [ ] Both Workers have the new secret: `pnpm exec wrangler secret list --name caltracker-web-staging` (in `apps/web`)
      and `--name caltracker-admin` (in `apps/admin`) both list `SUPABASE_SECRET_KEY` (names only; values are never
      shown). Without it, coach and admin sign-in security would fall back to the legacy key and break.
- [ ] Supabase -> Database -> Webhooks: none listed, or none sends a `service_role` key. Today there are none in code.
- [ ] Nothing else uses the legacy keys (checks below).

### Check legacy usage first

1. **Main check:** Dashboard -> Logs -> Logs Explorer, run this on `edge_logs` (last 7 days). It lists requests whose `apikey` was a
   legacy JWT key, with the caller's User-Agent:
   ```sql
   select payload.role as legacy_key, h.user_agent, count(*) as requests, max(timestamp) as last_seen
   from edge_logs
     cross join unnest(metadata) as m
     cross join unnest(m.request) as r
     cross join unnest(r.headers) as h
     cross join unnest(r.sb) as s
     cross join unnest(s.jwt) as jwt
     cross join unnest(jwt.apikey) as apikey
     cross join unnest(apikey.payload) as payload
   where payload.role in ('anon', 'service_role')
   group by legacy_key, h.user_agent
   order by last_seen desc
   limit 100;
   ```
   The iPhone app's User-Agent normally carries its build number (`<app name>/16 CFNetwork/…`). Expect no rows from builds below 17 for a
   few days, and no `service_role` rows at all. A `service_role` row means something still holds the old key; find it
   before going on. If the new keys also show up here under role `anon`, add `payload.signature_prefix` to the
   select. The legacy anon key's rows have the same prefix as the first characters of the anon key's third part.
2. Extra, if the dashboard shows it: Settings -> API Keys -> **Legacy API Keys** tab, a "last used" time for `anon`
   and `service_role` older than the 7-day wait. The migration guide says there is no automatic usage indicator, so
   don't rely on this alone.
3. If Claude has Management API access, it can read whether the legacy keys are on:
   `curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" https://api.supabase.com/v1/projects/vfjnnofocxbpnhwpvkva/api-keys/legacy`.

### Switch off

Product owner: Dashboard -> Settings -> API Keys -> **Legacy API Keys** tab -> **Disable JWT-based API keys** ->
confirm. (Management API equivalent: `PUT /v1/projects/vfjnnofocxbpnhwpvkva/api-keys/legacy?enabled=false`. Supabase
marks this endpoint as temporary.)

Then, within the hour, repeat the Phase 1 checklist on the website, the admin site, the phone (build 17) and the Edge
Function logs.

**What stops working (expected):** builds 14–16 (every request returns 401), the previous owner's copy of the
`service_role` key, and anything that still sends `eyJ…` keys. **What keeps working:** everything in the table above,
signed-in sessions (user JWTs are unchanged), Storage URLs, pg_cron jobs, and the local stack and CI.

**Rollback (instant):** the same tab -> **Re-enable JWT-based API keys**, or
`PUT …/api-keys/legacy?enabled=true`. The old keys come back unchanged, so old builds work again without a new build.

**Afterwards:** delete the GitHub secrets `STAGING_SUPABASE_ANON_KEY` and `STAGING_SUPABASE_SERVICE_ROLE_KEY`, and the
Worker secret `SUPABASE_SERVICE_ROLE_KEY` on both Workers. A later PR can remove the fallbacks.

## Still open after Phase 3

Turning off the legacy *API keys* doesn't retire the legacy *JWT secret*. Anyone who copied that secret could still
make their own tokens. Closing that is a separate move, still with no sign-outs: Settings -> JWT Keys -> **Migrate
JWT secret**, rotate to the new signing key, and after more than an hour revoke the legacy secret. Revoking it requires
the legacy API keys to be off first. Check `verify_jwt` and `getClaims` first (Supabase "JWT Signing Keys" guide).
Plan it as its own task.

Sources: Supabase docs "Migrating to publishable and secret API keys", "Understanding API keys", "Edge Functions
authorization headers", "JWT Signing Keys", and the Management API spec (`/v1/projects/{ref}/api-keys`,
`/api-keys/legacy`), read 2026-11-28.
