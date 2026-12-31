# Sovafit security model

Read this before every security review. To report a vulnerability, see `SECURITY.md`. If this page and the code
disagree, treat it as a finding.

Checked by reading `origin/main` at `913829ac` (24 Dec 2026), not a live system. Items marked **[not verified]** can't
be confirmed from the code. Never list an open weakness here: this repo can be read by anyone.

## 1. What we protect, most sensitive first

1. **Body and health data:** progress photos, InBody scans, measurements, limitations and assessments, date of birth, sex.
2. **Daily life:** meals, workouts, steps, check-ins.
3. **Private talk:** messages, group chats, documents, a coach's private notes and flags.
4. **Accounts:** sign-ins, coach and admin second-step codes, invite and reset links.
5. **Billing:** plan, payments, invoices, referrals, provider keys.
6. **The keys to it all:** Supabase service key, deploy secrets, app update channel.

## 2. Who may see what

A *workspace* is one coach's business. It is the main wall in the system.

| Person | May see | Must never see |
|---|---|---|
| Signed-out | App switches (`app_config`), the invite page for a valid token, public exercise pictures | Anything about a person or workspace |
| Client | Own logs, meals, metrics, plans, awards, photos and coach conversation; documents and recipes shared with them; groups they are in; their own body-part flags (they can change or delete the ones they added) | Other clients' data; the coach's private notes, the coach's note on a flag, General flags, limitations, assessments, insights, drafts and prices |
| Client as community member | Community posts, comments and reactions; authors' names and photos | Other members' health data, email, or the full member list |
| Client paused by billing (when that lock is switched on) | Their own access status | Workspace data |
| Coach (owner or staff) | Their own workspace, **only after the second sign-in step**; progress photos only while the client consents | Any other workspace; workspace data after a password alone, except their own membership row and the workspace's name, which sign-in needs |
| Another workspace | Only the shared built-in exercises and foods, and foods someone chose to share by barcode (name, numbers, barcode; never who shared or reported it) | Everything else |
| Admin, `readonly` | Overview, coaches, clients (email masked), send logs | Unmasked client email, client "view as" |
| Admin, `support` | Also their own audit entries and a client "view as" snapshot (each view is recorded); may move or remove a client, send a password-reset email or a test push, and resend or cancel invites; reviews shared foods that wait or were reported (never sees who wrote or reported them) | Other admins' audit entries, billing, admin management |
| Admin, `owner` | Also every audit entry, billing, admins, adding and deleting coaches | |

Removing a client ends the client's access. The coach keeps the training history, but the progress photo records go.

## 3. Where the walls are

**The database is the real wall. Screens and server code are extra layers, never the only one.**

- **Row rules (RLS):** `supabase/migrations/`, tests in `supabase/tests/`. Every table in the `public` schema has RLS.
  Who-is-who comes from helpers: `is_coach_of`, `is_client_in`, `my_coach_workspaces`, `my_client_workspaces`. Use them.
- **Coach second step in the database:** `20261121010000_coach_db_enforcement.sql`. A restrictive `coach_two_step` rule
  covers workspace tables and storage. `coach_db_enforcement.test.sql` fails if a new table or function skips it.
- **`security definer` functions bypass row rules**, so each must check the caller itself. All pin `search_path`.
- **Column grants:** some columns are readable only through a function (date of birth, sex) or by the server (referral
  billing fields).
- **Files:** every bucket is private except `exercise-images`. Paths start with the workspace id, except `avatars`
  (the person's id) and coaches' own `exercise-images` (`custom/<workspace id>/`); size and type are limited. Signed links last from 2 minutes (progress photos, web) to 1 hour. Consent: `20261214400000_progress_photos.sql`.
- **Edge Functions:** `supabase/functions/`, settings in `supabase/config.toml`. Those with `verify_jwt = false` prove
  the caller another way: `accept-invite` (invite token), `award-workout` (user token or job secret), `billing-webhook`
  (signature, then facts re-fetched from the provider), `send-push`, `billing-trial`, `billing-retry`, `insights-run`
  (shared secret). `billing-cancel` takes no workspace or subscription from the request: the workspace comes from the
  sign-in, and the database checks the owner. `billing-check` takes a subscription id from an owner admin only, and only
  reads at the provider.
- **Service key (skips row rules), web and admin:** only `apps/web/src/lib/coach-security/store.ts`,
  `apps/web/src/lib/marketing/service.ts`, `apps/web/src/worker/vouch.ts` (with `vouch-config.ts`) and
  `apps/admin/src/lib/admin-security/store.ts`. A new place needs a security review.
- **Coach website:** `requireCoach` on every page and action, enforced by `guard-coverage.test.ts`.
- **Admin website:** `requireAdmin(role)` on every page and action, and `private.admin_require` again in the database.
  Sessions last 12 hours; five wrong codes lock for 15 minutes. Changing admins, deleting a workspace and resetting a
  coach's second step need a code from the last 10 minutes.
- **Phone:** session encrypted with a key held in the device Keychain (`apps/mobile/src/lib/secure-storage.ts`,
  `device-secret.ts`). Signing out clears saved data (`sign-out.ts`).
- **Analytics:** an allow-list (`packages/shared/src/analytics/sanitize.ts`). Coach web recordings are off; if
  switched on, they mask text and inputs and block photos and charts. The phone has no recordings.
- **Release:** `review-record.yml` (independent review), `scripts/migration-lint.ts` (stops destructive changes),
  `_deploy.yml` (keeps staging and production apart).

## 4. Realistic threats, in order

1. **Our own change opens a wall.** A new table, column, function or file rule shows one coach's or client's data to
   another. The most likely, and the reason for most of the checklist.
2. **A coach's account is taken over:** reused password, phishing, shared laptop. One coach means many clients.
3. **A signed-in person calls the API directly**, with other people's ids, skipping our screens.
4. **A secret or one-time link leaks** through the repo, logs, a command line, a forwarded message or another app.
5. **An admin account or tool is misused.** It reaches every workspace.
6. **Billing is tricked or repeats itself:** forged or repeated events, double taps, retries, race conditions.
7. **Data outlives a deletion:** files, copies, analytics or notifications left after someone deletes or opts out.
8. **A bad dependency, build step or app update** reaches everyone at once.
9. **Abuse:** invite spam, sign-up floods, scraping.

## 5. What we accept for now, and why

- **Exercise pictures are public**, including coaches' own. They load fast and are not client data. Never put a client
  photo in that bucket.
- **A signed link works for whoever holds it until it expires.** Photos need links; sensitive ones get short lives.
- **Coaches keep a removed client's training history.** It is their business record. Account deletion erases it.
- **Support admins can view a client's app data.** Needed to help people; every view is recorded.
- **Second-step checks have an emergency off switch** (`app_config`), so a fault can't lock out every coach. On by
  default; turning one off is an owner decision.
- **Messages are not end-to-end encrypted.** The server needs them for push and moderation. Don't promise otherwise.

## 6. What always needs the owner's yes

- **Deletes:** any migration or job that removes or overwrites people's data, and `allow_destructive`.
- **Login:** sign-in, sign-up, passwords, second step, sessions, invite and reset links, the emergency switches.
- **Billing:** prices, charges, refunds, limits, pausing, provider keys.
- **Who can see data:** any wider access, new admin power, public bucket, new outside service or analytics field.

An agent's approval, a green test run or a "standing yes" for routine releases does not cover these four.

## 7. Review checklist (each comes from a mistake we made)

1. **New column on an existing table:** does an older whole-table grant already expose it?
2. **Definer function:** does it tie the caller to the row *before* any lookup, so errors can't reveal what exists? Are
   `public` and `anon` revoked?
3. **New table:** RLS, `coach_two_step`, and tests that another workspace, another client, a removed coach, a
   password-only coach and a signed-out caller are all refused?
4. **Do tests cross the real boundary?** A mocked database call has hidden a real mismatch before.
5. **Links and tokens:** single use, never in an app-scheme link, a log or a command line, and never able to switch the
   signed-in account silently?
6. **Missing or wrong setting:** does it stop, or fall through to production or an address someone else can choose?
7. **Twice, or at the same time:** double tap, retry, repeated event, two workers. Does the retry limit really count?
8. **"Already exists":** do we check its state and owner before calling it success?
9. **Outside input:** are ids and event names validated before use in a filter, path or request? Is there a timeout?
10. **Migration:** newest version of the function copied, unique timestamp, safe order with web, app and functions, and
    do backfills set off triggers (messages, awards, charges)?
11. **Removal, opt-out, account deletion:** do rows, files, caches and analytics go, and does nothing point to a missing
    file?
12. **Same rule in two places:** is it only in `packages/shared` or the database, not re-typed in an app?

## 8. Not verified from code

Hosted Supabase Auth settings (captcha, leaked-password check, session rules), current values of the emergency
and billing-lock switches, GitHub and Cloudflare account access, backup restores. Check these in their dashboards.
