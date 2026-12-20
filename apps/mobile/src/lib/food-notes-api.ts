// Food notes (nutrition screen 4): the caller's own row, saved only through save_my_food_notes. Allergy answers are
// health information: nothing here logs or reports the notes themselves, only error codes.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { CLIENT_PAUSED_MESSAGE, foodNotesFromRow, foodNotesRpcArgs, type Database, type FoodNotes } from '@caltracker/shared';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { isNetworkFailure } from './network-failure';
import { supabase } from './supabase';

export const FOOD_NOTES_LOAD_FAILED = "Couldn't load your food notes.";
export const FOOD_NOTES_OFFLINE = 'You’re offline. Your answers are kept here; send them when you’re back online.';
export const FOOD_NOTES_LOAD_OFFLINE = 'You’re offline, so we can’t load your answers. Try again when you’re back online.';
export const FOOD_NOTES_SAVE_FAILED = "Couldn't send your food notes. Please try again.";
export const FOOD_NOTES_CLEAR_FAILED = "Couldn't clear your food notes. Please try again.";

const COLUMNS = 'diet, diet_own, cannot_eat, cannot_eat_own, leave_out, leave_out_own, like_proteins, like_meals, weeknight_minutes';

export class FoodNotesError extends Error {
  constructor(
    message: string,
    readonly kind: 'offline' | 'paused' | 'failed',
  ) {
    super(message);
  }
}

function toError(e: unknown, failed: string, offline: string = FOOD_NOTES_OFFLINE): FoodNotesError {
  if (isPausedRefusal(e)) {
    reportPausedRefusal();
    return new FoodNotesError(CLIENT_PAUSED_MESSAGE, 'paused');
  }
  if (isNetworkFailure(e)) return new FoodNotesError(offline, 'offline');
  return new FoodNotesError(failed, 'failed');
}

/** The caller's saved notes in this workspace, or null when they have sent none. */
export async function fetchMyFoodNotes(userId: string, workspaceId: string): Promise<FoodNotes | null> {
  const { data, error } = await supabase.from('client_food_notes').select(COLUMNS).eq('workspace_id', workspaceId).eq('client_id', userId).maybeSingle();
  if (error) throw toError(error, FOOD_NOTES_LOAD_FAILED, FOOD_NOTES_LOAD_OFFLINE);
  return data ? foodNotesFromRow(data) : null;
}

/** Sends the notes (everything empty deletes the row). Throws a FoodNotesError with the message to show. */
export async function saveMyFoodNotes(workspaceId: string, notes: FoodNotes): Promise<void> {
  // The generated Args type marks p_weeknight_minutes as a number, but the function takes null (not answered).
  const args = foodNotesRpcArgs(workspaceId, notes) as Database['public']['Functions']['save_my_food_notes']['Args'];
  const { error } = await supabase.rpc('save_my_food_notes', args);
  if (error) throw toError(error, FOOD_NOTES_SAVE_FAILED);
}

/** Deletes the caller's own notes in this workspace (clear_my_food_notes). Throws a FoodNotesError with the message to show. */
export async function clearMyFoodNotes(workspaceId: string): Promise<void> {
  const { error } = await supabase.rpc('clear_my_food_notes', { p_workspace_id: workspaceId });
  if (error) throw toError(error, FOOD_NOTES_CLEAR_FAILED);
}

/** Whether the caller has sent food notes in this workspace: null while unknown or when the check failed (no prompt). */
export function useFoodNotesSent(userId: string | null, workspaceId: string | null): boolean | null {
  const [sent, setSent] = useState<boolean | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !workspaceId) return undefined;
      let alive = true;
      fetchMyFoodNotes(userId, workspaceId).then(
        (n) => alive && setSent(n !== null),
        () => alive && setSent(null),
      );
      return () => {
        alive = false;
      };
    }, [userId, workspaceId]),
  );
  return sent;
}
