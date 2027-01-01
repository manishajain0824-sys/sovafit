import { amrapLabel, amrapTargetReps, formatRest, formatSetsSummary, isAmrap, weightIsEach, type UnitsLike, type WorkoutDoc } from '@caltracker/shared';

export type PreviewExercise = { id: string; name: string; summary: string; spoken: string; sets: number; rest: string; note: string | null; tag: string | null; perRound: string | null };
export type PreviewBlock = { id: string; kind: WorkoutDoc['blocks'][number]['kind']; amrap: string | null; exercises: PreviewExercise[] };
export type PreviewGroup = { id: string; heading: string | null; blocks: PreviewBlock[] };

/** The workout as read-only text rows, grouped by section in order (no heading for exercises outside a section). */
export function previewGroups(doc: WorkoutDoc, units: UnitsLike): PreviewGroup[] {
  const groups: PreviewGroup[] = [];
  for (const block of doc.blocks) {
    const section = doc.sections.find((s) => s.id === block.sectionId) ?? null;
    const id = section?.id ?? 'none';
    let group = groups[groups.length - 1];
    if (!group || group.id !== id) {
      group = { id, heading: section?.name ?? null, blocks: [] };
      groups.push(group);
    }
    // An AMRAP is a time and one round's reps: no sets and no rest.
    const amrap = isAmrap(block) ? [amrapLabel(block), block.amrap?.name].filter(Boolean).join(' · ') : null;
    group.blocks.push({
      id: block.id,
      kind: block.kind,
      amrap,
      exercises: block.exercises.map((e) => {
        const s = formatSetsSummary(e.sets, e.trackingType, units, {
          weightPerSide: e.weightPerSide === true,
          weightEach: weightIsEach(e.equipment, e.exerciseName),
          perSide: e.perSide ?? null,
        });
        const rest = e.sets.find((x) => x.restSeconds > 0)?.restSeconds ?? 0;
        const reps = amrap && e.sets[0] ? amrapTargetReps(e.sets[0]) : null;
        return {
          perRound: reps === null ? null : `${reps} ${reps === 1 ? 'rep' : 'reps'} per round`,
          id: e.id,
          name: e.exerciseName,
          summary: s.text,
          spoken: s.spoken,
          sets: s.count,
          rest: formatRest(rest),
          note: e.note,
          tag: e.clientPicks ? 'Client picks the numbers' : null,
        };
      }),
    });
  }
  return groups;
}
