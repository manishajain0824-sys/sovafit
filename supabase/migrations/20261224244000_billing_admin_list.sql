set local lock_timeout = '5s';

-- Billing: the admin's list of what needs a person, and a safe way out when a coach can't be deleted.
--
-- 1. The Razorpay plan a checkout was made on is saved with it (billing_checkout_plan).
-- 2. Every answer Razorpay gives about a subscription is saved by the server (billing_check_save), never by a click.
-- 3. "Razorpay doesn't know this subscription" allows a deletion for one hour, and only when it is proven
--    (private.billing_not_found_until). An end is saved as before, by billing_apply.
-- 4. Running plans are read about once a week (claim_billing_running): an end whose message got lost is found.
-- 5. admin_billing_list: one row per thing to look at. admin_billing_mark_handled: with a note, who and when.
-- 6. The 180-day clean-up also empties a message with an error or a flag once it is handled.
--
-- Deploy: this migration, then the functions billing-check, billing-checkout and billing-retry. No switch changes.

-- 1. The plan of a checkout ------------------------------------------------------------------------------------------------
-- A subscription can only be made on a plan of the same Razorpay account and mode (test or live). A key that reads this
-- plan is therefore the right key for the subscription. Null for older checkouts: then nothing can be proven.
alter table public.billing_checkout_attempts add column razorpay_plan_id text;

create function public.billing_checkout_plan(p_subscription_id text, p_plan_id text) returns void
language sql security definer set search_path = '' as $$
  update public.billing_checkout_attempts set razorpay_plan_id = p_plan_id
  where razorpay_subscription_id = p_subscription_id and razorpay_plan_id is null and p_plan_id ~ '^[A-Za-z0-9_]{1,40}$';
$$;

-- 2. What Razorpay answered ------------------------------------------------------------------------------------------------
alter table private.billing_subscription_checks
  add column answer text check (answer in ('ended', 'there', 'not_found')),
  add column razorpay_status text,
  add column answered_at timestamptz,
  add column right_account boolean not null default false,  -- the plan of this subscription was read with the same key
  add constraint billing_subscription_checks_answered check ((answer is null) = (answered_at is null));

create function private.billing_subscription_workspace(p_subscription_id text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select b.workspace_id from public.workspace_billing b
     where p_subscription_id in (b.razorpay_subscription_id, b.replacement_subscription_id) limit 1),
    (select a.workspace_id from public.billing_checkout_attempts a where a.razorpay_subscription_id = p_subscription_id));
$$;

-- For the function billing-check: whose subscription it is, and the plan it was made on.
create function public.billing_check_target(p_admin uuid, p_subscription_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ws uuid := private.billing_subscription_workspace(p_subscription_id);
begin
  perform private.admin_require_owner_id(p_admin);
  if v_ws is null then
    raise exception 'unknown_subscription' using errcode = 'P0002';
  end if;
  return jsonb_build_object('workspace_id', v_ws, 'plan_id',
    (select a.razorpay_plan_id from public.billing_checkout_attempts a where a.razorpay_subscription_id = p_subscription_id));
end;
$$;

-- 3. When "not found" allows a deletion --------------------------------------------------------------------------------------
-- The time until which it does, or null. All of it must hold:
--   the newest answer is "not found", less than an hour old, and the same key read this subscription's own plan;
--   nobody ever approved it as far as we know: not linked, no payment, no word from Razorpay that it was approved. If we
--   know better, "not found" contradicts it, and a person has to find out why;
--   the checkout is over a day old.
create function private.billing_not_found_until(p_ws uuid, p_subscription_id text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select k.answered_at + interval '1 hour'
  from private.billing_subscription_checks k
  join public.billing_checkout_attempts a on a.razorpay_subscription_id = k.subscription_id
  where k.subscription_id = p_subscription_id and a.workspace_id = p_ws
    and k.answer = 'not_found' and k.right_account and a.razorpay_plan_id is not null
    and k.answered_at > now() - interval '1 hour' and a.created_at < now() - interval '1 day'
    and p_subscription_id in (select x from private.billing_unapproved_checkouts(p_ws) x);
$$;

-- Saves one answer. p_admin: the owner admin who pressed Check (written to the audit trail), or null for the daily check.
-- p_plan_id: the plan the same key could read right after "not found"; only the checkout's own plan counts.
-- 'unreadable' (no answer, or one we don't understand) keeps the last answer and its time, but a proof ends with it.
create function public.billing_check_save(p_admin uuid, p_subscription_id text, p_answer text, p_status text default null,
  p_plan_id text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := private.billing_subscription_workspace(p_subscription_id);
  v_status text := case when p_status is null or p_status in ('created', 'authenticated', 'active', 'pending', 'halted',
    'paused', 'cancelled', 'completed', 'expired') then p_status else 'other' end;
  v_right boolean;
  v_until timestamptz;
begin
  if p_admin is not null then
    perform private.admin_require_owner_id(p_admin);
  end if;
  if v_ws is null then
    raise exception 'unknown_subscription' using errcode = 'P0002';
  end if;
  v_right := p_answer = 'not_found' and p_plan_id is not null and exists (select 1 from public.billing_checkout_attempts a
    where a.razorpay_subscription_id = p_subscription_id and a.razorpay_plan_id = p_plan_id);
  insert into private.billing_subscription_checks as k (subscription_id, workspace_id, checked_at, answer, razorpay_status,
    answered_at, right_account)
  values (p_subscription_id, v_ws, now(), nullif(p_answer, 'unreadable'), case when p_answer <> 'unreadable' then v_status end,
    case when p_answer <> 'unreadable' then now() end, v_right)
  on conflict (subscription_id) do update set checked_at = now(), answer = coalesce(excluded.answer, k.answer),
    razorpay_status = case when excluded.answer is null then k.razorpay_status else excluded.razorpay_status end,
    answered_at = coalesce(excluded.answered_at, k.answered_at), right_account = excluded.right_account;
  v_until := private.billing_not_found_until(v_ws, p_subscription_id);
  if p_admin is not null then
    perform private.admin_audit_as(p_admin, 'check_billing_subscription', null, jsonb_build_object('workspace_id', v_ws,
      'subscription_id', p_subscription_id, 'answer', p_answer, 'razorpay_status', v_status, 'delete_allowed_until', v_until));
  end if;
  return jsonb_build_object('delete_allowed_until', v_until);
end;
$$;

-- As in 20261224240000; new: a subscription that is proven unknown at Razorpay doesn't block, for as long as that lasts.
create or replace function private.admin_delete_coach_blocker(p_admin uuid, p_ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_admin)
      then 'You can''t delete a workspace you belong to.'
    when exists (select 1 from public.workspace_members m join public.admin_users a on a.user_id = m.user_id
                 where m.workspace_id = p_ws and m.role in ('owner', 'staff'))
      then 'A coach in this workspace is a Sovafit admin. Remove them on the Admins page first.'
    -- Deleting the workspace removes its billing row, so Razorpay would keep charging with no workspace to apply it to.
    -- Whatever the plan's status here: only a confirmed end at Razorpay counts.
    when exists (select 1 from private.billing_unended_subscriptions(p_ws) u
                 where private.billing_not_found_until(p_ws, u.sub) is null)
      then 'You can’t delete this coach yet. Razorpay may still charge this coach. Stop the payments first: Ask the coach to '
        || 'open Settings › Subscription and choose “Cancel plan” or “Stop the payments”. Or cancel the subscription in the '
        || 'Razorpay dashboard. Then come back and delete.'
    -- Workouts, substitutes and logs refuse to lose an exercise (on delete restrict). Another workspace can't normally
    -- use this workspace's custom exercises; refuse clearly (before any file is removed) instead of failing on the
    -- foreign key if one ever does. supabase/tests/admin_coach.test.sql checks every such key is covered here.
    when exists (select 1 from public.workout_exercises we join public.workout_blocks b on b.id = we.block_id
                 join public.workouts w on w.id = b.workout_id join public.exercises e on e.id = we.exercise_id
                 where e.workspace_id = p_ws and w.workspace_id <> p_ws)
      or exists (select 1 from public.workout_substitutes s join public.exercises e on e.id = s.exercise_id
                 where e.workspace_id = p_ws and s.workspace_id <> p_ws)
      or exists (select 1 from public.log_exercises le join public.log_blocks b on b.id = le.block_id
                 join public.workout_logs l on l.id = b.log_id join public.exercises e on e.id = le.exercise_id
                 where e.workspace_id = p_ws and l.workspace_id <> p_ws)
      then 'Another workspace uses this coach''s custom exercises, so it can''t be deleted. Ask a developer.'
    else ''
  end;
$$;

-- The Delete coach window, as in 20261110004000; new: blocker_kind, so the window can say what fits.
--   may_charge       a subscription that was approved, or that we can't tell
--   never_approved   only checkouts nobody approved: there is no plan to cancel
--   other            not about Razorpay; '' = nothing blocks
create or replace function public.admin_coach_delete_preview(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_name text;
  v_owner uuid;
  v_blocker text;
  v_kind text;
begin
  perform private.admin_require('owner');
  select w.name into v_name from public.workspaces w where w.id = p_workspace_id;
  if v_name is null then
    raise exception 'admin: no such workspace' using errcode = 'P0002';
  end if;
  select m.user_id into v_owner from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.role = 'owner' order by m.created_at limit 1;
  v_blocker := private.admin_delete_coach_blocker(auth.uid(), p_workspace_id);
  v_kind := case
    when v_blocker = '' then ''
    when position('Razorpay may still charge' in v_blocker) = 0 then 'other'
    when exists (select 1 from private.billing_unended_subscriptions(p_workspace_id) u
      where u.sub not in (select x from private.billing_unapproved_checkouts(p_workspace_id) x)) then 'may_charge'
    else 'never_approved'
  end;
  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'workspace_name', v_name,
    'coach_id', v_owner,
    'coach_name', private.admin_name(v_owner),
    'counts', private.admin_workspace_counts(p_workspace_id),
    'delete_account_ids', to_jsonb(private.admin_workspace_accounts_to_delete(p_workspace_id)),
    'blocker', v_blocker,
    'blocker_kind', v_kind);
end;
$$;

-- 4. Running plans, about once a week --------------------------------------------------------------------------------------
-- claim_billing_unended leaves them out and claim_billing_reconcile waits for the end of the paid period (up to a year).
create function public.claim_billing_running(p_limit integer default 25)
returns table (workspace_id uuid, subscription_id text)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.billing_enabled() then
    return;
  end if;
  return query
  with due as (
    select b.workspace_id as ws, u.sub
    from public.workspace_billing b
    cross join lateral private.billing_unended_subscriptions(b.workspace_id) u
    left join private.billing_subscription_checks k on k.subscription_id = u.sub
    where u.place < 2 and b.status in ('active', 'past_due')
      and (k.checked_at is null or k.checked_at < now() - interval '6 days 12 hours')
      and not exists (select 1 from public.billing_cancel_requests c
        where c.razorpay_subscription_id = u.sub and c.status = 'open')
    order by k.checked_at nulls first, u.sub
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
  ), marked as (
    insert into private.billing_subscription_checks as k (subscription_id, workspace_id, checked_at)
    select d.sub, d.ws, now() from due d
    on conflict on constraint billing_subscription_checks_pkey do update set checked_at = now()
  )
  select d.ws, d.sub from due d;
end;
$$;

-- 5. The list --------------------------------------------------------------------------------------------------------------
-- handled_by has no foreign key: like the audit trail, it stays when the admin's account is deleted.
alter table public.billing_events
  add column handled_at timestamptz,
  add column handled_by uuid,
  add column handled_note text,
  add constraint billing_events_handled check (
    (handled_at is null and handled_by is null and handled_note is null)
    or (handled_at is not null and handled_by is not null and handled_note is not null and processed_at is not null));
alter table public.billing_email_outbox
  add column handled_at timestamptz,
  add column handled_by uuid,
  add column handled_note text,
  add constraint billing_email_outbox_handled check (
    (handled_at is null and handled_by is null and handled_note is null)
    or (handled_at is not null and handled_by is not null and handled_note is not null));

-- p_ws null: every coach, without test workspaces. With p_ws: that coach only (the Delete coach dialog), and then also a
-- checkout nobody approved, however new. Ids, amounts, dates and our own words only: never card, UPI, contact details or
-- the message itself. Errors come as one of our own words, never as text from Razorpay or the database.
--   subscription_ended   its end is saved; for a double charge: one of the two subscriptions has ended
--   right_account        "not found" was the answer of the right account, even when the hour is over
--   paid_twice_listed    receipts: this coach also has a double charge row, which says what to refund
--   ends_with_trial      never approved: it ends when the trial ends, not after 48 hours
--   plan_running         rows about a subscription: this coach has a running plan on another one
--   reason               of an event that was given up: timeout, razorpay_failed, wrong_key, not_saved or other
-- The most urgent rows come first: money, then what to look at, what is waiting, and the rest.
create function public.admin_billing_list(p_ws uuid default null, p_limit integer default 200)
returns table (kind text, workspace_id uuid, workspace_name text, happened_at timestamptz, reason text, event_type text,
  subscription_id text, subscription_ended boolean, payment_id text, paid_at timestamptz, amount_minor bigint,
  currency text, other_payment_id text, other_paid_at timestamptz, last_answer text, last_status text,
  last_answered_at timestamptz, delete_allowed_until timestamptz, right_account boolean, paid_twice_listed boolean, ends_with_trial boolean,
  plan_running boolean,
  can_check boolean, handle_kind text, handle_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query
  with paid as (
    select bp.*, coalesce(bp.paid_at, bp.created_at) as at,
      bp.razorpay_subscription_id is not distinct from b.razorpay_subscription_id as linked
    from public.billing_payments bp
    left join public.workspace_billing b on b.workspace_id = bp.workspace_id
    where bp.status = 'captured' and not bp.charge_after_cancel and bp.workspace_id is not null
      and bp.period_start is not null and (p_ws is null or bp.workspace_id = p_ws)
  ), doubles as (
    -- Two payments for the same time (the rule of billing_queue_receipt). x is the one to refund: the one that isn't on
    -- the subscription the plan runs on, else the later one.
    select x.*, o.razorpay_payment_id as other_id, o.at as other_at, o.razorpay_subscription_id as other_sub,
      x.razorpay_subscription_id is distinct from o.razorpay_subscription_id as two
    from paid x
    join paid o on o.workspace_id = x.workspace_id and o.id <> x.id
      and o.period_start < x.period_end and o.period_end > x.period_start
      and case when x.linked <> o.linked then o.linked else (x.at, x.id) > (o.at, o.id) end
  ), subs as (
    select b.workspace_id as ws, u.sub, u.place, u.made, k.answer, k.razorpay_status, k.answered_at,
      q.status as asked, q.requested_at, q.failed_reason, b.plan_ended_at,
      u.sub in (select x from private.billing_unapproved_checkouts(b.workspace_id) x) as unapproved,
      (u.place < 2 and b.status in ('active', 'past_due')) as running,
      (u.place >= 2 and b.status in ('active', 'past_due')) as other_running,
      (b.status = 'trialing' and coalesce(b.trial_ends_at > now(), false)) as in_trial,
      -- The rule of billing_checkout_prepare: Solo chosen in the trial starts when the trial ends.
      (b.status = 'trialing' and coalesce(b.trial_ends_at > now(), false) and exists (select 1 from public.billing_checkout_attempts a
        where a.razorpay_subscription_id = u.sub and a.tier_code = 'solo')) as with_trial
    from public.workspace_billing b
    cross join lateral private.billing_unended_subscriptions(b.workspace_id) u
    left join private.billing_subscription_checks k on k.subscription_id = u.sub
    left join lateral (select c.status, c.requested_at, c.failed_reason from public.billing_cancel_requests c
      where c.razorpay_subscription_id = u.sub order by c.requested_at desc, c.id limit 1) q on true
    where p_ws is null or b.workspace_id = p_ws
  ), sub_rows as (
    select s.*, case
        when s.answer = 'ended' then 'ended_not_saved'
        when s.answer = 'not_found' then 'not_found'
        when s.asked = 'failed' then 'cancel_failed'
        when s.asked = 'open' then case when s.requested_at < now() - interval '15 minutes' then 'cancel_waiting' end
        when s.running then null
        -- It ends by itself within 48 hours, or when the trial ends: only a person who wants to delete now needs it sooner.
        when s.unapproved then case when p_ws is not null or (s.made < now() - interval '3 days' and not s.with_trial) then 'never_approved' end
        when s.in_trial then null  -- a plan chosen in the trial: it starts when the trial ends
        -- The Paid twice row already says to cancel this one. The Delete dialog has no such row, so there it stays.
        when p_ws is null and exists (select 1 from doubles d where d.two and d.workspace_id = s.ws and d.razorpay_subscription_id = s.sub) then null
        else 'deletion_blocked'
      end as row_kind
    from subs s
  ), events as (
    select e.*, coalesce(e.workspace_id, private.billing_subscription_workspace(i.sub), bp.workspace_id) as ws, i.sub, i.pay,
      bp.paid_at, bp.amount_minor, bp.currency, coalesce(e.workspace_name, bp.workspace_name) as ws_name
    from public.billing_events e
    cross join lateral (select e.payload #>> '{payload,subscription,entity,id}' as sub,
      coalesce(e.payload #>> '{payload,payment,entity,id}', e.payload #>> '{payload,refund,entity,payment_id}',
        e.payload #>> '{payload,dispute,entity,payment_id}') as pay) i
    left join public.billing_payments bp on bp.razorpay_payment_id = i.pay
    where e.handled_at is null
      and ((e.processed_at is null and e.attempts >= 10)
        or (e.processed_at is not null and (e.error is not null or e.flag is not null)
          -- The end of a subscription that was never handed out: it can't charge, so there is nothing to do.
          and not (e.flag is not distinct from 'unknown_subscription'
            and e.event_type in ('subscription.cancelled', 'subscription.completed'))))
  ), rows as (
    select case when d.two then 'double_charge_two_subscriptions' else 'double_charge_one_subscription' end as kind,
      d.workspace_id as ws, d.workspace_name as ws_name, d.at as happened_at, null::text as reason, null::text as event_type,
      d.razorpay_subscription_id as sub, d.razorpay_payment_id as pay, d.at as paid_at, d.amount_minor, d.currency,
      d.other_id, d.other_at, d.other_sub, false as twice, false as with_trial, false as other_running, null::text as handle_kind, null::uuid as handle_id
    from doubles d
    union all
    select 'receipt_held', r.workspace_id, null, r.created_at, r.reason, null, r.razorpay_subscription_id,
      bp.razorpay_payment_id, bp.paid_at, bp.amount_minor, bp.currency, null, null, null,
      exists (select 1 from doubles d where d.workspace_id = r.workspace_id), false, false, 'receipt', r.id
    from public.billing_email_outbox r
    left join public.billing_payments bp on bp.id = r.payment_id
    where r.handled_at is null and r.status = 'skipped'
      and r.reason in ('double_charge', 'amount_differs', 'period_unknown', 'date_unverified')
      and coalesce(bp.status, 'captured') <> 'refunded' and (p_ws is null or r.workspace_id = p_ws)
    union all
    select s.row_kind, s.ws, null, case s.row_kind when 'ended_not_saved' then s.answered_at when 'not_found' then s.answered_at
        when 'cancel_failed' then s.requested_at when 'cancel_waiting' then s.requested_at
        when 'never_approved' then s.made else coalesce(s.plan_ended_at, s.made) end,
      case when s.row_kind = 'cancel_failed' then substring(s.failed_reason from '^still [a-z]{1,20} at Razorpay$') end, null, s.sub,
      null, null, null, null, null, null, null, false, s.with_trial, s.other_running, null, null
    from sub_rows s where s.row_kind is not null
    union all
    select case when e.processed_at is null then 'gave_up' else 'flagged' end, e.ws, e.ws_name, e.received_at,
      case when e.processed_at is not null then coalesce(substring(e.flag from '^[a-z_]{1,80}$'), 'other')
        when e.error ~* 'timed? ?out' then 'timeout'
        when e.error ~ '^razorpay [a-z]+ call failed' then 'razorpay_failed'
        when e.error ~ '^key mode:' then 'wrong_key'
        when e.error ~ '^billing_apply:' then 'not_saved'
        else 'other' end,
      e.event_type, e.sub, e.pay, e.paid_at, e.amount_minor, e.currency, null, null, null, false, false, false, case when e.processed_at is not null then 'event' end,
      case when e.processed_at is not null then e.id end
    from events e
    where p_ws is null or e.ws = p_ws
  )
  select r.kind, r.ws, coalesce(w.name, r.ws_name), r.happened_at, r.reason, r.event_type, r.sub,
    exists (select 1 from public.billing_cancel_requests c where c.razorpay_subscription_id in (r.sub, r.other_sub) and c.status = 'confirmed'),
    r.pay, r.paid_at, r.amount_minor, r.currency, r.other_id, r.other_at, k.answer, k.razorpay_status, k.answered_at,
    case when r.ws is not null and r.sub is not null then private.billing_not_found_until(r.ws, r.sub) end,
    coalesce(k.right_account, false), r.twice, r.with_trial, r.other_running,
    -- Check works for a subscription of ours whose end isn't saved yet.
    r.kind not in ('double_charge_one_subscription', 'receipt_held', 'flagged') and r.sub is not null
      and private.billing_subscription_workspace(r.sub) is not null
      and not exists (select 1 from public.billing_cancel_requests c where c.razorpay_subscription_id = r.sub and c.status = 'confirmed'),
    r.handle_kind, r.handle_id
  from rows r
  left join public.workspaces w on w.id = r.ws
  left join private.billing_subscription_checks k on k.subscription_id = r.sub
  where p_ws is not null or not coalesce(w.is_test, false)
  order by array_position(array['cancel_failed', 'double_charge_two_subscriptions', 'double_charge_one_subscription', 'deletion_blocked',
      'receipt_held', 'flagged', 'cancel_waiting', 'ended_not_saved', 'not_found', 'never_approved', 'gave_up'], r.kind),
    r.happened_at desc nulls last, r.sub, r.pay, r.handle_id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

-- p_kind and p_id: handle_kind and handle_id of the row. Changes nothing at Razorpay and sends nothing. Can't be undone.
create function public.admin_billing_mark_handled(p_kind text, p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_ws uuid;
  v_about text;
begin
  perform private.admin_require('owner');
  perform private.admin_require_fresh();  -- can't be undone: a code from the last 10 minutes, like the other owner changes
  if char_length(v_note) not between 3 and 500 then
    raise exception 'note_required' using errcode = '22023';
  end if;
  -- An email or UPI id, a phone or a card number doesn't belong here.
  if v_note ~ '@|[0-9]{10}|[0-9]{5}[ -][0-9]{5}|([0-9]{4}[ -]){3}[0-9]' then
    raise exception 'note_private' using errcode = '22023';
  end if;
  if p_kind = 'event' then
    update public.billing_events e set handled_at = now(), handled_by = auth.uid(), handled_note = v_note
    where e.id = p_id and e.handled_at is null and e.processed_at is not null and (e.error is not null or e.flag is not null)
    returning e.workspace_id, e.razorpay_event_id into v_ws, v_about;
  elsif p_kind = 'receipt' then
    update public.billing_email_outbox r set handled_at = now(), handled_by = auth.uid(), handled_note = v_note
    where r.id = p_id and r.handled_at is null and r.status = 'skipped'
      and r.reason in ('double_charge', 'amount_differs', 'period_unknown', 'date_unverified')
    returning r.workspace_id, r.email_key into v_ws, v_about;
  else
    raise exception 'unknown_kind' using errcode = '22023';
  end if;
  -- Unknown, handled already, or not finished yet (being retried, or given up: nothing is saved, so it can't be handled).
  if v_about is null then
    raise exception 'not_on_the_list' using errcode = '55000';
  end if;
  perform private.admin_audit('handle_billing_item', null,
    jsonb_build_object('kind', p_kind, 'id', p_id, 'about', v_about, 'workspace_id', v_ws));
end;
$$;

-- 6. The clean-up ----------------------------------------------------------------------------------------------------------
-- As in 20261224243000; new: an error or a flag keeps the message only until a person handled it. The 180 days count from
-- the later of the two moments.
create or replace function private.billing_empty_old_events() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_emptied integer;
begin
  if not exists (select 1 from public.app_config c where c.billing_event_cleanup_enabled) then
    return 0;
  end if;
  update public.billing_events e set payload = '{}'::jsonb
  where e.id in (
    select o.id from public.billing_events o
    where o.processed_at < now() - interval '180 days'
      and ((o.error is null and o.flag is null) or o.handled_at < now() - interval '180 days')
      and position('.' in o.event_type) > 0
      and o.payload <> '{}'::jsonb
    order by o.processed_at
    limit 500
    for update skip locked);
  get diagnostics v_emptied = row_count;
  return v_emptied;
end;
$$;

-- 7. Rights ----------------------------------------------------------------------------------------------------------------
revoke execute on function private.billing_subscription_workspace(text), private.billing_not_found_until(uuid, text),
  private.admin_delete_coach_blocker(uuid, uuid), private.billing_empty_old_events()
  from public, anon, authenticated, service_role;
revoke execute on function public.billing_checkout_plan(text, text), public.billing_check_target(uuid, text),
  public.billing_check_save(uuid, text, text, text, text), public.claim_billing_running(integer)
  from public, anon, authenticated;
grant execute on function public.billing_checkout_plan(text, text), public.billing_check_target(uuid, text),
  public.billing_check_save(uuid, text, text, text, text), public.claim_billing_running(integer) to service_role;
revoke execute on function public.admin_billing_list(uuid, integer), public.admin_billing_mark_handled(text, uuid, text)
  from public, anon;
grant execute on function public.admin_billing_list(uuid, integer), public.admin_billing_mark_handled(text, uuid, text)
  to authenticated;
