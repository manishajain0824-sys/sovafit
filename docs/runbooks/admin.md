# Admin site runbook

The admin site is at **https://admin.sovafit.app** (Cloudflare Worker `caltracker-admin`, app `apps/admin`), on the
**production** database (the project once called `caltracker-staging` is now named `sovafit-production`; docs/runbooks/environments.md).
Deploy production builds it with `NEXT_PUBLIC_APP_ENV=production`, so the yellow **STAGING** tag is gone from the
first production deploy on. An optional staging copy is https://test-admin.sovafit.app (Worker
`sovafit-admin-staging`, staging Environment variable `STAGING_DEPLOY_ADMIN=true`), on the staging project, with
the tag.

It deploys with the web app, from `.github/workflows/_deploy.yml` (Deploy staging / Deploy production). It uses the
GitHub secrets the web app already uses (`*_SUPABASE_URL`, `*_SUPABASE_PUBLISHABLE_KEY`, `*_SUPABASE_SECRET_KEY`,
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`). The site's pages hold only the public key; the secret key is a
server-side Worker secret. Every page and every database call checks that the person is an admin and has signed in
with two-step. For the staging copy, do the steps below once more on the staging project (separate admin rows,
separate authenticator entry "Sovafit Test admin", new Turnstile keys).

Do the steps below in order, once, after the first deploy has finished.

## 1. Turn on two-step sign-in (TOTP) for the staging project

Supabase Dashboard -> project `sovafit-production` -> Authentication -> Multi-Factor (MFA): turn on
**TOTP (authenticator app)**, so it allows both setting up a factor and verifying one. Save.

Without this, admins can't finish signing in. They get stuck on the "Set up two-step sign-in" page.

## 1b. Admin Worker secrets for two-step and sign-in protection (BEFORE deploying the security fix)

The security fix of 2026-11-28 checks every admin's two-step code on the admin site's server (5 wrong codes, then
15 minutes locked), records each checked session in the database (`admin_secure_sessions`, required by every admin
function, 12 hours), and puts Cloudflare Turnstile on the admin sign-in. Set these on the admin Worker **before** that
release deploys (they survive deploys), in `apps/admin`, signed in to Cloudflare:

```
pnpm exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY --name caltracker-admin
pnpm exec wrangler secret put TURNSTILE_SITE_KEY --name caltracker-admin
pnpm exec wrangler secret put TURNSTILE_SECRET_KEY --name caltracker-admin
```

- `SUPABASE_SERVICE_ROLE_KEY`: Supabase -> Project Settings -> API -> `service_role` (staging's). Used only by
  `apps/admin/src/lib/admin-security/store.ts`. Without it nobody can finish the code step.
- `TURNSTILE_*`: Cloudflare -> Turnstile. Either add `admin.sovafit.app` to the coach site's widget (then use the same
  two keys) or make a second widget (managed mode). Without the secret a production build refuses every admin sign-in.

**What admins notice:** the code is asked for as before. Owners adding or removing an admin, deleting a workspace or
resetting a coach's two-step are asked for a fresh code if the admin site last checked one more than 10 minutes ago
(the time is stored with the session by the server, not taken from the token). 12 hours after a sign-in began
(Supabase's own session start) the admin signs in again with password and code; a new code doesn't extend it.

The Deploy staging workflow checks these three exist on `caltracker-admin` before it touches the database, and stops if
one is missing. `SUPABASE_SECRET_KEY` (the new `sb_secret_…` key) works in place of `SUPABASE_SERVICE_ROLE_KEY`.

**If the admin Worker loses the key** (no admin can finish the code step, or every admin page fails): put the secret
back (command above). The database kill switch does **not** help here: the admin site's own server needs the key to
check codes and sessions. If the secret can't be restored quickly, roll the admin Worker back to the previous release
(Cloudflare -> Workers -> caltracker-admin -> Deployments) **and** run the kill switch below, since the old release
never records sessions.

**Database kill switch** (only together with a rollback as above, or if the database check itself misbehaves): in the
SQL editor, `update public.app_config set admin_db_two_step = false;` makes the database accept any aal2 admin session
again. The admin role and aal2 are still required. The 10-minute fresh code for owner changes is still asked for, but
while the switch is off the database takes its time from the token (the JWT's amr), which a code sent straight to
Supabase Auth can move: it is weaker until the switch is back on. Set it back to `true` as soon as possible.

## 2. Set the PostHog settings on the Worker (optional, but the Timeline needs them)

The client page's Timeline reads app events from PostHog on the server. Without these settings the page still works,
but the timeline shows database events only, with the note "Tracking timeline unavailable".

Both settings are stored as Worker secrets, so a deploy never blanks them. Run these on your own computer, in
`apps/admin`, signed in to Cloudflare (`pnpm exec wrangler login`):

```
pnpm exec wrangler secret put POSTHOG_PERSONAL_KEY --name caltracker-admin
pnpm exec wrangler secret put POSTHOG_PROJECT_ID --name caltracker-admin
```

Each command asks you to type the value at a hidden prompt.

- The key is a PostHog **personal API key**: PostHog -> your avatar -> Personal API keys. Give it only "Query: read".
- The project ID is the number in your PostHog project's URL.
- **Never paste the key into chat, a file, a GitHub issue or a commit.** Type it only at the wrangler prompt.

**Rotating the key:**
1. Create a new personal key in PostHog.
2. Run the first command again with the new key.
3. Delete the old key in PostHog.

## 3. Make the product owner the first owner

The first owner can't be added from the site, because adding admins needs an owner. So it's one SQL statement, run
once.

1. Make sure the owner's own email address (shown here as `owner@example.com`) has a **confirmed** Sovafit account on staging. If not, sign up in the app and
   confirm the email first.
2. Supabase Dashboard -> project `sovafit-production` -> SQL Editor -> run:

   ```sql
   insert into public.admin_users (user_id, role)
   select id, 'owner' from auth.users
   where lower(email) = lower('owner@example.com')  -- replace with the owner's real address and email_confirmed_at is not null;
   ```

   It should say "1 row". "0 rows" means the account doesn't exist or isn't confirmed yet.

## 4. The owner sets up the authenticator app

1. Open https://admin.sovafit.app and sign in with the Sovafit email and password.
2. The site shows "Set up two-step sign-in" with a QR code. Scan it with an authenticator app (Google Authenticator,
   1Password, Authy…), or type in the key shown under it.
3. Enter the 6-digit code and press **Verify**. You land on Overview. From then on, every sign-in asks for a code from
   the app.

If you lose the phone with the authenticator app, another owner (or the SQL Editor) has to help. Ask a developer to
remove your factor in Supabase -> Authentication -> Users -> your user -> MFA factors. You can then set it up again.

## 5. Adding other admins

An account can only be added once it has **exactly one verified authenticator**, so that nobody who only knows the
password can set one up first and become the admin.

1. They need a confirmed Sovafit account with exactly one authenticator set up. A coach can use the coach site's
   Security page. Anyone else opens `/set-up-two-step` on the admin site, signs in and scans the code; this gives no
   access. Check with them that they did it themselves.
2. Owner: Admins page -> enter their email, pick a role -> **Add admin** -> confirm. The roles:
   - **Support**: can see everything except billing and run support actions (resend invites, password reset, move a client, test
     notification, View as).
   - **Readonly**: can see the pages, with emails hidden, and no billing. Can't run actions.
   - **Owner**: everything, including managing admins. Billing (Billing log, CSV export, plans, seats, flags, revenue) is owner only, on the pages and in the database functions.
3. They sign in with their password and the code from their authenticator app.
4. Afterwards, check the **Audit log** page: their actions show up there.

To change a role, add the same email again with the new role. To remove someone, use **Remove**. The site never lets
you remove or demote the last owner.

## 6. Adding and deleting coaches (owners only)

Both live on the **Coaches** page and are shown only to owners. Support and readonly don't see them, and the database
and the `admin-coach` Edge Function refuse them anyway. Both go in the **Audit log** (`Added a coach`, `Deleted a coach`).

**Add a coach:** enter first name, last name, email and workspace name, then press **Add coach**. Sovafit creates
their account and workspace, and Supabase sends them the "You have been invited" email with a link to set a password
(the same email as `pnpm provision:coach`). Their workspace starts with the standard exercise library. An email that
already belongs to a coach, staff member, admin or client is refused with a message saying so.

**Delete a coach:** press **Delete coach** on the coach's row. The dialog shows what goes. Type the workspace name
exactly (same capitals and spaces), then press **Delete coach**. This can't be undone:

- It deletes the workspace and everything in it: programs, workouts, logs, messages, community, meals, custom exercises
  and their files.
- It deletes the coach's account, and any staff account that isn't in another workspace. A coach who also coaches in
  another workspace keeps their account.
- **Clients keep their accounts.** Each gets the email "Your coach has closed their Sovafit workspace". They show
  under **No coach** on the Clients page, and another coach can invite them.
- You can't delete a workspace you belong to, or one whose coach is an admin (remove them on the Admins page first).

If the done message says an email couldn't be sent or a coach account couldn't be removed, the workspace is still
gone. Ask a developer to check the `admin-coach` function logs (Supabase Dashboard -> Edge Functions -> admin-coach ->
Logs). If it says some files couldn't be removed, the developer sends the same delete request to `admin-coach` again (same
workspace id and name): the workspace is gone, so it only removes the files that are left.

**Setup:** none. The `admin-coach` function deploys with the others, and it uses secrets the project already has for
`send-invite` (`RESEND_API_KEY`, `PUBLIC_SITE_URL`). The client email comes from `CalTracker <hello@sovafit.app>`. To
use another sender, set the function secret `NOTICE_FROM_EMAIL`.

## 7. Switching to production (at go-live)

Superseded by the production/staging split (29 Nov 2026): the current project became production in place, so the
owner row and TOTP already exist there, and step 2 and 3 are what `_deploy.yml` now does. Kept for history:

1. Turn on TOTP in the production project (step 1, on production).
2. Change the admin build in the production deploy so it uses production's `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (not the legacy anon key, [supabase-api-keys.md](supabase-api-keys.md)), and `NEXT_PUBLIC_APP_ENV=production`. That last one hides the STAGING tag.
3. Remove the admin build and deploy steps from the staging workflow, so staging stops overwriting the site.
4. Bootstrap the owner in production (step 3, on production) and set up two-step again. Admin rows don't copy over
   between projects.
5. Point the PostHog secrets at the production PostHog project, if it is a different one (step 2).
