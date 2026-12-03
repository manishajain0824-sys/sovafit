# Client metrics: one-client or all-client metrics, clients add and log their own

Date: 2 Dec 2026 · Requested by the head coach (product owner authority)

## Why
Coaches track body parts the six standard tiles don't cover (biceps, hips, thigh…), sometimes for one client,
sometimes for everyone. Clients want to track their own too. Today only the coach can make a metric, it always
belongs to the whole workspace, and the client app never shows it.

## Goals
- Coach adds a metric from a client's Metrics tab and picks **This client only** or **All clients** (the metric, never the values).
- Coach logs a value (e.g. Biceps 13.4 in); it appears on the client's Metrics screen in the app.
- Client adds their own metric in the app (always for themselves only) logs values and edits/deletes their OWN values; never the coach's (head coach, 2 Dec, final).
- Coach sees and can log a client's own metrics on that client's Metrics tab.
- Coach can later widen a one-client metric to all clients.

## Non-goals
- No change to the six built-in metrics, Apple Health import or InBody scans.
- No narrowing an all-client metric back to one client.

## Anti-goals
- A one-client metric must never appear in other clients' lists (coach site or app).
- One client must never see another client's metric or values.
- Installed app builds without the update must keep working.

## Approaches (picked: 1)
1. **Each metric carries its scope (picked).** `custom_metrics.client_id`: null = all clients, set = that client only;
   plus who created it (coach / client). Clean lists, RLS can enforce privacy per client.
2. Every metric workspace-wide, hidden per client through layouts. Faster, but one-client and client-made metrics
   clutter every client's list and the client's private metric would be readable by all workspace members. Rejected.

## Decided
- Scope choice lives in the coach site "Add metric" form; default **This client only** (my call: safer, smaller blast radius).
- An all-client metric shows on every client's Metrics tab (current and future): added as shown to the workspace default
  layout and appended to existing per-client layouts.
- Client-made metric: client_id = the client, created_by_role = 'client'. The client can rename or remove (archive) it; the coach can too.
- Values: still one row per value in body_metrics. Clients may now log custom values (trigger currently blocks it).
  Client: edits/deletes only values the client typed in. Coach: edits/deletes every value of the client, coach- or
  client-entered (head coach, 2 Dec, final). Apple Health imports stay read-only for both (a re-sync would overwrite an
  edit); either side may delete one (my call). Keep who last changed a value (edited_by / edited_by_role).
- A client editing a value also notifies the coach ("Maya changed Hips to 38.4 in", my call).
- Client-made metrics stay that client's: the coach can't widen them to all clients (privacy, my call).
- Coach-made one-client metrics show a small "<Name> only" chip on the Metrics tab (my call).
- Tablet rail: bell at the top of the rail (my call). Rename the existing "Use for <Name> only" layout switch so it
  doesn't clash with the new "Only for <Name>" group (my call).
- The coach is notified whenever a client logs a value for any metric (head coach, 2 Dec). Channel (picked 2 Dec): a bell with an unread count on
  the coach site, opening a list ("Maria logged Biceps 13.6 in · 2h ago"); tapping an item opens that client's Metrics tab
  and marks it read; the client also gets a "new" dot in the coach's Clients list. No email, no push. Only values the
  client types in notify; automatic Apple Health imports don't (my call: they'd flood the bell).
- Units: same kinds as today (length / weight / percent / number), converted to each viewer's units.
- Client app part ships over the air; database change is a forward migration.

## Left to the builder
- Exact RLS for custom_metrics select (workspace-wide rows for members; client rows only for that client + coaches).
- Archive vs delete for a client's metric with values (keep history, hide tile).
- Copy and placement details, following the approved mockups.
