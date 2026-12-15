import type { FlagSide, FlagType, IsoDate, MyFlag, HoldFlag } from '@caltracker/shared';
import { holdFlagsFromRows, rowToMyFlag, type MyFlagRow } from './my-flags-logic';
import { supabase } from './supabase';

// The client's injuries & limitations (You tab). Everything goes through the four functions in
// supabase/migrations/20261124002000_client_flags_client_access.sql: they return the client's flags without the
// coach's private note, and change only flags the client added (42501 otherwise). Health data: errors carry only the
// database code, never a note. Nothing is saved on the phone.

export const MY_FLAGS_LOAD_FAILED = 'Could not load your injuries. Pull down to try again.';
export const MY_FLAG_SAVE_FAILED = 'Could not save that. Check your connection and try again.';

const failed = (what: string, code: string | undefined) => new Error(`${what} failed${code ? ` (${code})` : ''}`);

let revision = 0;
/** Goes up when the client changes a flag here, so cached Auto progression (held by flags) is read again. */
export const flagsRevision = (): number => revision;

async function fetchMyFlagRows(workspaceId: string): Promise<MyFlagRow[]> {
  const { data, error } = await supabase.rpc('my_client_flags', { p_workspace_id: workspaceId });
  if (error) throw failed('flags read', error.code);
  return data;
}

/** The client's flags with this coach, newest first. Throws when they can't be read. */
export async function fetchMyFlags(workspaceId: string): Promise<MyFlag[]> {
  return (await fetchMyFlagRows(workspaceId)).flatMap((r) => rowToMyFlag(r) ?? []);
}

/** The same flags for the weight hold, which must also see rows this version can't show. */
export async function fetchMyHoldFlags(workspaceId: string): Promise<HoldFlag[]> {
  return holdFlagsFromRows(await fetchMyFlagRows(workspaceId));
}

export type MyFlagInput = { region: string; side: FlagSide; type: FlagType; since: IsoDate; note: string };

/** Adds a flag (no id) or changes one the client added. The coach is told (Home › Needs attention). */
export async function saveMyFlag(workspaceId: string, input: MyFlagInput, id?: string): Promise<string> {
  const { data, error } = await supabase.rpc('save_my_client_flag', {
    p_workspace_id: workspaceId,
    p_region: input.region,
    p_side: input.side,
    p_type: input.type,
    p_since: input.since,
    p_note: input.note,
    ...(id ? { p_flag_id: id } : {}),
  });
  if (error) throw failed('flag save', error.code);
  revision += 1;
  return data;
}

/** Healed today (the phone's date), or open again. */
export async function setMyFlagHealed(id: string, healed: boolean, today: IsoDate): Promise<void> {
  const { error } = await supabase.rpc('set_my_client_flag_healed', { p_flag_id: id, p_healed: healed, p_on: today });
  if (error) throw failed('flag heal', error.code);
  revision += 1;
}

/** Deletes a flag the client added. */
export async function deleteMyFlag(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_my_client_flag', { p_flag_id: id });
  if (error) throw failed('flag delete', error.code);
  revision += 1;
}
