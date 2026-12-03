# Swap today's workout without starting it

Date: 2 Dec 2026 · Requested by the head coach (product owner authority). Builds on PR #54 (workout swap).

## Why
Today, picking a workout in "Swap today's workout" starts it at once. Clients often swap in the morning and train
later; the swap should only change what today's card shows.

## Behaviour (decided)
- Client taps Swap, picks a workout (From your coach / Repeat what you did). The sheet closes, NOTHING starts.
- Today's card (Today tab and Workouts tab) now shows the chosen workout with Start workout / Preview, like a planned
  one. No "Swapped from …" line on the card (head coach).
- Right after swapping, an "Undo" (toast/snackbar style) shows for **1.4 seconds** (head coach). Undo restores the
  original card. Put the duration in one named constant.
- The Swap button stays on the new card, so the client can swap again (my call).
- "Build my own" keeps starting at once (nothing to show on a card) (my call).
- The swap is stored on the server right away (head coach: option 1): the coach site shows "Swapped A for B" on that
  day immediately, before the client trains, and it survives reinstall / a second device. If the client never trains,
  the coach sees the swap (not "Missed" for the original… show it as swapped, not done).
- When the client starts and saves the swapped workout, the log is recorded as a swap exactly as today
  (workout_logs.replaces_workout_id + swap_kind) so existing coach views keep working.
- Undo (or a later swap) replaces/clears the stored swap. A swap is for one planned workout on one day.

## Constraints
- Client app change must be JS-only (over the air). Older builds (no planned-swap support) keep today's behaviour.
- Swap still only available when the coach allowed it (client_settings.allow_workout_swap); DB enforces it.
- New table/columns via migration with RLS + pgTAP (cross-workspace and cross-client access fails).
- Shared logic in packages/shared with unit tests.

## Left to the builder
- Table shape for the pending swap and how the card resolves "what's on today".
- Coach site wording/placement for a swap not yet done.
