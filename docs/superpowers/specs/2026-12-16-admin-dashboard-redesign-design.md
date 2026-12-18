# Admin dashboard redesign

Date: 16 Dec 2026. Follows `2026-11-09-admin-dashboard-design.md`. Money and free access follow
`2026-11-29-coach-billing-design.md`; UI follows `docs/design/ui-rules.md`.

**Status:** P1 (design system), P2 (menu shell) and real-data role Homes are approved to ship on 19 Dec 2026; all sample
data is removed (a Home shows a real number or "Not built yet"). The component gallery is hidden in production.
Permissions, database work and everything after that are not approved yet.

## 1. Owner answers
| Question | Answer |
|---|---|
| Scope | Build everything over time, in dependency order, small PRs, release groups |
| Menu | Role tabs: Business, Support, Billing, Content, Health, Growth. Permission per role in the database; Home changes by role |
| Who | Two owners only. Income is owners-only |
| "Healthy" rule | As in section 3 |
| Alerts | Email, owners only |
| App settings | In admin, 6-digit code + reason. Two-step switches are never in the UI |
| View-as | A reason is required |
| Free access | Hand-given free months at most 2 per coach per year; email 14 days before the end; ends to "choose a plan"; sign-up comp codes allowed; Monday summary email to the owners |
| Influencer share | 20% for 12 months for influencers we recruit; recorded by hand, paid by bank transfer, never automatic |
| Support | Support email, notes box, account-deletion request list. No tickets |
| Emergency lock / banner | Not now |

## 2. Tabs and Homes
| Tab | Contents |
|---|---|
| Business | Health, coaches, trials, free access, active clients, trends, "Needs you" |
| Support | Search, person pages, notes, view-as, resend and reset, move client, deletion requests, community reports |
| Billing | Income, payments, invoices and GST, free access and comp codes, promo codes, influencer statements, export |
| Content | Foods, exercises, stickers: counts, newest, hide or unhide global items |
| Health | Daily checks, notifications, scheduled jobs, free-tier meters, builds in use, email delivery, app settings, activity, admins, last backup and database connections |
| Growth | Referral codes, who invited whom, months earned and used, abuse flags (referral rules D1-D12) |

Roles: owner (all tabs), support (Support, Health read), content (Content), readonly (Health, Business without money).
The database decides; the menu only hides. Phone width (< 600) has a bottom bar (Home, up to three tabs, More), tablet a
76 px icon rail, desktop (>= 1200) a 232 px grouped sidebar. Nothing under 12 px; 200% text size works; Light and Dark.

## 3. "Healthy" rule
`businessHealth(inputs)` in `packages/shared`, thresholds as named constants, first match wins:
- **Problem:** daily check failed or not run for 26 h; database or storage at 90% or more; more than half of at least 10
  notifications failed in 24 h; (billing live) a halted payment or webhook error in 24 h.
- **Watch:** a check warned; a meter at 80% or more, or under 3 months left; a non-test coach quiet for 14 days; an
  urgent "Needs you" item older than 24 h; (billing live) a coach past due.
- **Healthy** otherwise. Reasons are always listed. No data is never healthy.

Money shows "Money: not live yet" until billing is switched on. Never a made-up zero.

## 4. Preview stage (approved)
- Painter tokens in admin, Light and Dark, self-hosted fonts, component gallery at `/gallery` (owner only, no data
  calls, not in the menu).
- Role tabs and Homes use **today's** roles and **today's** `admin_*` functions. Anything else is labelled "Not built
  yet" or "Sample data". No page anyone can open today is taken away.
- No migration, no new or changed `admin_*` function, no change to sign-in, `requireAdmin`, role rank, CSP or Turnstile.
- Nothing goes to staging or production: the preview is screenshots and a local run.

Left for later from the shell PR: the URL moves (`/overview`, `/billing`, `/logs`, `/audit`) and merging the Activity views into one URL (the menu already says Activity, with the audit log as a tab).

## 5. Build order after the preview (not yet approved)
| Step | Work | Ships |
|---|---|---|
| P3a | Capability table and `admin_require_cap`; same pass and fail as today, proved by a pgTAP matrix from `pg_proc`; unmapped function = refused | alone |
| P3b | Income owners-only across every function that shows money, with the web hiding the tiles in the same release | alone |
| P4, P5 | Home data (one call per Home), `businessHealth`, "Needs you", owner email alerts, final Homes | group |
| A1 | App settings with allow-list and audit | alone |
| A2-A5, A15, A16 | Support, community reports, content, health | group |
| A6-A8 | Comp writer (billing stream), comp end job, Monday email; comp screens stay off until the email is live | group |
| A9-A10 | Sign-up comp codes | alone |
| A11-A14 | Billing, influencer, promo and growth screens (after the billing and referral streams) | group |

## 6. Required before the step named
- **P3:** add no `content` enum value (it would rank above owner); it comes with A15, added before `readonly`. The role
  capability table has RLS, no grants, changes only by migration and has an audit trigger. Decide email masking per
  capability. A new admin or role change emails both owners at once.
- **A6/A8:** every money-giving action emails both owners at once; no comp to a workspace the acting admin owns or
  belongs to; a global monthly ceiling as a database constant; a missed Monday email is a "Problem". Say how the
  12-month comp length and the 2 hand-given months differ, and what happens to existing comped workspaces.
- **A9:** hard ceilings on uses per code, active codes and months x uses; one private inner function with two callers;
  no workspace id parameter on the sign-up path; a use only for a verified email; one uniform "code not valid" answer;
  Turnstile and server-derived IP rate limit; codes never in logs or audit fields.
- **All money and access actions:** `admin_require_fresh()` inside the function, with a "stale session refused" test.
  Comp-code create, role changes and billing switches need a new code each time.
- **A2:** add the view-as reason as a new signature, deploy the web, then drop the old one.
- `admin_home_summary` takes no role parameter. The alert job prunes `cron.job_run_details`; check the free email limits.

## 7. Costs and limits
No new paid or third-party service. pg_cron for scheduled work. Every new table or job states its free-tier cost.

## 8. Open (defaults until the owner answers)
Influencer share is after GST and the payment fee; support address support@caltracker.app; reported community posts are
not hidden; deleted photos are not kept.
