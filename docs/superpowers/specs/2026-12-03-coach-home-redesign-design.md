# Coach Home redesign — design note (3 Dec 2026)

Approved mockup: sovafit-ops/mockups/coach-home-redesign (index.html, shots/, data-recon.md). Head coach decisions, 3 Dec:
check-ins = **Forms returned**; sessions = **Upcoming workouts** + a new 7-day **Schedule** page; Messages icon in the
header on iPad/desktop only; PR line shows the new weight only; adherence = done ÷ workouts already due.

## What the coach sees (gate on)

Header: date + greeting (the weekly summary line goes), Messages icon with an unread dot (iPad/desktop only; the phone
keeps its tab dot) and the bell. "Training now" stays on top, only while someone trains, and is not reorderable.

Eight sections, in the coach's order, each (except Search) hideable and collapsible with a chevron:

| key | Section | Content |
|---|---|---|
| `search` | Search | today's client search, full width (movable, never hidden or collapsed) |
| `quick` | Quick actions | Add client (`/clients?invite=1`), New workout (workout builder) |
| `assess` | Run an assessment | today's RunHero |
| `overview` | Client overview | 4 stats for Last 7 days / Last 30 days / Custom range (≤ 366 days), one RPC |
| `upcoming` | Upcoming workouts | planned workouts today → +6 days: relative day label, client, workout, N exercises, "~N min last time", Next marker, today's action button; "View schedule" → `/schedule` |
| `attention` | Needs attention | today's list; chips All · Assessments · Missed · Forms (+ Plan ending, Scan due when > 0) |
| `activity` | Recent activity | newest 5 of: workout finished, PR (new weight only), assessment saved, form returned; View all → `/activity` |
| `pinned` | Pinned forms | unchanged |

Edit Home (button under the sections): a list with drag handles (pointer drag with a drop line; keyboard: focus the
handle, Space to pick up, ↑/↓ to move, Space/Enter to drop, Esc to cancel), a Shown/Hidden switch per row, Reset to
default, Done. Saved per coach across devices.

## Data

- **`coach_home_prefs`** (coach_id, workspace_id) PK: `section_order`, `hidden`, `collapsed` (text[] of section keys,
  ≤ 20 short `[a-z_]` keys), `period` ('7d' | '30d' | 'custom') + `period_from`/`period_to` (custom only, ≤ 366 days).
  RLS exactly like `form_pins`: only the coach himself, only in a workspace he coaches (my_coach_workspaces, which
  needs a vouched session), plus the restrictive `coach_two_step` policy. Written through `save_coach_home_prefs`
  (security invoker upsert). Removed when the coach leaves the workspace. Unknown keys are ignored by the web and
  missing keys appended in default place, so sections can be added later without a migration.
- **`coach_home_overview(p_workspace, p_from, p_to, p_tz)`** → one row: `active_clients`, `paused_clients`,
  `due_workouts`, `done_workouts`, `forms_sent`, `forms_returned`, `new_prs`. Security definer, `search_path=''`,
  refuses (42501) unless `is_coach_of(p_workspace)` (vouched session included). Rules:
  - active = client members not in `paused_clients`; all other numbers cover active clients only.
  - due = planned workouts scheduled p_from..min(p_to, yesterday), plus today's when done; done = a completed log of
    the workout, or (no log in progress on it) a completed swap log replacing it (`isDealtWith`, #173).
  - forms: `client_forms` filled by the client, created in the period (coach's time zone); returned = submitted.
  - new PRs: distinct (client, log, exercise) from `awards.result.prs` achieved in the period (coach's time zone).
  - New indexes: workouts (workspace_id, scheduled_on) for calendar rows; client_forms (workspace_id, created_at);
    awards (workspace_id, created_at) replacing awards (workspace_id).
- Upcoming/Schedule: the planned workouts Home already reads, plus one small read of exercise counts for the next 7
  days. "~N min last time" = the client's latest completed log of a workout with the same name in Home's 30-day read.
- Recent activity: Home's existing reads (finished logs, awards, assessments) plus one read of the newest submitted
  forms and the PR exercises' names.

## Rollout

`HOME_V2_EVERYONE = false` (lib/home-v2.ts). On for internal accounts (`analytics_internal()`, the same answer the
light/dark refresh uses, now shared with pages through the shell's chrome context). Gate off = today's Home exactly.
Styled only with existing `--ct-*` tokens and the `--ctx-*` refresh values with fallbacks, so it works in all four
combinations (refresh off/on × light/dark).

## Deviations from the mockup

- "Sessions" → Upcoming workouts (no clock times or booked sessions exist); "Check-ins" → Forms returned.
- PR line shows the new value only ("Step-up 40 lb"), no "+10 lb" (previous best is not stored).
- Messages icon hidden on phones (tab bar has the dot).
- Muscle anatomy art: RunHero keeps its current licensed picture.
