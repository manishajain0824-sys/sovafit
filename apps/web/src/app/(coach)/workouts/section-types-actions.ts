'use server';

import { sectionTypesFromRow, sectionTypesProblem, sectionTypesToRow, type SectionType } from '@caltracker/shared';
import { type ActionFailure, fail } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The "+ Section" menu's section types, a workspace setting (workout_section_types; coach feedback #9). The workspace
// id comes from the session, never the browser; RLS and save_workout_section_types allow only its coaches.

/** The workspace's list (the built-in five while none is saved). */
export async function loadSectionTypes(): Promise<SectionType[]> {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('workout_section_types')
    .select('names, hidden')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(`Could not load section types: ${error.message}`);
  return sectionTypesFromRow(data);
}

export type SaveSectionTypesOutcome = { ok: true; types: SectionType[] } | (ActionFailure & { problem?: string });

/** Saves the whole list (added, renamed, reordered, hidden); answers with it as stored. */
export async function saveSectionTypes(types: SectionType[]): Promise<SaveSectionTypesOutcome> {
  const { workspaceId } = await requireCoach();
  const valid =
    Array.isArray(types) && types.every((t) => t !== null && typeof t === 'object' && typeof t.name === 'string' && typeof t.shown === 'boolean');
  if (!valid) return fail('request_invalid', 'action:workouts.saveSectionTypes');
  const problem = sectionTypesProblem(types);
  if (problem) return { ...fail('section_types_invalid', 'action:workouts.saveSectionTypes'), problem };
  const row = sectionTypesToRow(types);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_workout_section_types', { p_workspace: workspaceId, p_names: row.names, p_hidden: row.hidden });
  if (error) {
    return fail(error.code === '23514' ? 'section_types_invalid' : 'section_types_save_failed', 'action:workouts.saveSectionTypes');
  }
  return { ok: true, types: sectionTypesFromRow(row) };
}
