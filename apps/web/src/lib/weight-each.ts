import type { SupabaseClient } from '@supabase/supabase-js';
import { weightIsEach } from '@caltracker/shared';
import type { Database } from '@caltracker/shared';

/**
 * Of these exercises, the dumbbell and kettlebell ones (their equipment, see weightIsEach): their Weight per side reads
 * "8 lb each" on the coach's log screens, every other one "/ side" (board WB4). One query; empty on an error, so the
 * screens fall back to "/ side".
 */
export async function loadEachExerciseIds(supabase: SupabaseClient<Database>, ids: readonly string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const { data, error } = await supabase.from('exercises').select('id, name, equipment').in('id', unique);
  if (error) return [];
  return data.filter((e) => weightIsEach(e.equipment, e.name)).map((e) => e.id);
}

/** A log exercise's own id and its substitutes' ids, so "each" is known for whichever one the client chooses. */
export const exerciseAndOptionIds = (e: { exerciseId: string; substituteOptions?: ReadonlyArray<{ exerciseId: string }> }): string[] => [
  e.exerciseId,
  ...(e.substituteOptions ?? []).map((o) => o.exerciseId),
];
