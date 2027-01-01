import type { SupabaseClient } from '@supabase/supabase-js';
import { settingsWeekPlan, type Database, type SettingsCard } from '@caltracker/shared';

// The settings card's one write, with the coach's own sign-in and no AI call or question count. Only the Confirm
// button's click handler calls it (components/sova/settings-card.tsx; sova-imports.test.ts checks the import graph).
// The database checks everything again: whose client this is, that they did not switch Sova off, that their nutrition is
// still what the card showed, the days, and the tick for a risky change.

/** `changed`: the card is out of date. `past`: its first day has passed. Only `saved` wrote anything; `unknown` may have. */
export type SettingsOutcome = 'saved' | 'off' | 'changed' | 'past' | 'failed' | 'unknown';
const ANSWERS: readonly unknown[] = ['saved', 'off', 'changed', 'past'];

function write(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, { ask, mark }: SettingsCard, checked: boolean) {
  const who = { p_workspace: workspaceId, p_client: clientId, p_mark: mark, p_checked: checked };
  switch (ask.kind) {
    case 'calories':
      return supabase.rpc('assistant_set_calories', { ...who, p_calories: ask.calories });
    case 'temporary':
      return supabase.rpc('assistant_set_temporary_goal', { ...who, p_calories: ask.calories, p_starts_on: ask.start, p_ends_on: ask.end });
    case 'week':
      return supabase.rpc('assistant_set_week_plan', { ...who, p_starts_on: ask.start, p_high_days: ask.highDays, p_extra_carbs_g: settingsWeekPlan(ask).extra.carbs });
  }
}

export async function confirmSovaSettings(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, card: SettingsCard, checked: boolean): Promise<SettingsOutcome> {
  try {
    const { data, error } = await write(supabase, workspaceId, clientId, card, checked);
    // Someone added a temporary goal on those days meanwhile: read it again, and the card says so.
    if (error?.code === '23P01') return 'changed';
    // A database refusal has a five-character code; anything else never got an answer.
    if (error) return /^[0-9A-Z]{5}$/.test(error.code ?? '') ? 'failed' : 'unknown';
    const status = (data as { status?: unknown } | null)?.status;
    return ANSWERS.includes(status) ? (status as SettingsOutcome) : 'unknown';
  } catch {
    return 'unknown';
  }
}
