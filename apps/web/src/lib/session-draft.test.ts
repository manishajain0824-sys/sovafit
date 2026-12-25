import { describe, expect, it } from 'vitest';
import { addLogExercise, addLogSet, removeLogSet, swapLogExercise, undoSwapLogExercise, addStraightBlock, completeSet, emptyWorkout, startLogFromWorkout, updateActual, type LogTreeRow, type WorkoutLogDoc } from '@caltracker/shared';
import { logRowToDoc } from '@caltracker/shared';
import { DRAFT_MAX_AGE_MS, decodeDraft, draftKey, encodeDraft, mergeDrafts, ownSaveLanded, staleDraftKeys, usableDrafts, type Draft } from './session-draft';

let n = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const T = '2026-11-10T10:00:00.000Z';
const NOW = Date.parse('2026-11-10T12:00:00.000Z');
const COACH = 'coach-1';

function started(revision = 1): WorkoutLogDoc {
  const w = addStraightBlock(emptyWorkout(makeId, 'Legs'), { id: makeId(), name: 'Squat', trackingType: 'weight_reps' }, makeId);
  return { ...startLogFromWorkout(w, makeId, T), revision };
}
const sets = (l: WorkoutLogDoc) => l.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets));
const weigh = (l: WorkoutLogDoc, i: number, kg: number) => updateActual(l, sets(l)[i]!.id, { actualWeightKg: kg });
const draft = (base: WorkoutLogDoc, doc: WorkoutLogDoc, over: Partial<Draft> = {}): Draft => ({ userId: COACH, tabId: 'tab-a', savedAt: NOW - 1000, base, doc, ...over });
const stored = (d: Draft) => ({ key: draftKey(d.doc.id, d.tabId), raw: encodeDraft(d) });

describe('mergeDrafts', () => {
  it('takes a kept copy whole when the server is still at the copy it grew from', () => {
    const server = started(5);
    const kept = weigh(server, 0, 47);
    const m = mergeDrafts(server, [draft(server, kept)]);
    expect(m.doc).toEqual(kept);
    expect(m.restored).toBe(true);
    // The kept change is also queued, so a refused (stale) save redoes it on the newer copy.
    expect(m.unsaved).toHaveLength(1);
    expect(m.unsaved[0]!.revision).toBe(kept.revision);
  });

  it('keeps a whole copy\'s added set too, when nothing changed on the server', () => {
    const server = started(5);
    const kept = addLogSet(server, server.blocks[0]!.exercises[0]!.id, makeId, T);
    const m = mergeDrafts(server, [draft(server, kept)]);
    expect(sets(m.doc)).toHaveLength(sets(kept).length);
    expect(m.partial).toBe(false);
    expect(m.shapeChanged).toBe(true);
  });

  it('two tabs: A lost its save (base 5, at 9); B saved the server on to 8. A\'s weight and B\'s sets both stay', () => {
    const base = started(5);
    const a = { ...weigh(base, 0, 47), revision: 9 };
    const server = { ...updateActual(completeSet(base, sets(base)[1]!.id, T), sets(base)[1]!.id, { actualReps: 12 }), revision: 8 };
    const m = mergeDrafts(server, [draft(base, a)]);
    expect(sets(m.doc)[0]!.actualWeightKg).toBe(47);
    expect(sets(m.doc)[1]).toMatchObject({ actualReps: 12 });
    expect(sets(m.doc)[1]!.completedAt).not.toBeNull();
    expect(m.doc.revision).toBe(9);
    expect(m.unsaved).toHaveLength(1);
  });

  it('a weight changed in another tab since stays, and says so (A 100 over base 80, B saved 110)', () => {
    const base = { ...weigh(started(5), 0, 80), revision: 5 };
    const a = weigh(base, 0, 100);
    const server = { ...weigh(base, 0, 110), revision: 7 };
    const m = mergeDrafts(server, [draft(base, a)]);
    expect(sets(m.doc)[0]!.actualWeightKg).toBe(110);
    expect(m.partial).toBe(true);
  });

  it('remembers when a copy taken whole changed the sets, for a refused save later', () => {
    const server = started(5);
    const kept = addLogSet(server, server.blocks[0]!.exercises[0]!.id, makeId, T);
    expect(mergeDrafts(server, [draft(server, kept)]).shapeChanged).toBe(true);
    expect(mergeDrafts(server, [draft(server, weigh(server, 0, 40))]).shapeChanged).toBe(false);
  });

  it('says so when a change could not be redone on a server copy that moved on', () => {
    const base = started(5);
    const kept = weigh(addLogSet(base, base.blocks[0]!.exercises[0]!.id, makeId, T), 0, 50);
    const server = { ...weigh(base, 1, 30), revision: 6 };
    const m = mergeDrafts(server, [draft(base, kept)]);
    expect(m.partial).toBe(true);
    expect(sets(m.doc)[0]!.actualWeightKg).toBe(50);
    expect(sets(m.doc)).toHaveLength(sets(base).length);
  });

  it('puts edits made on this page since it opened on top', () => {
    const base = started(5);
    const kept = weigh(base, 0, 47);
    const m = mergeDrafts(base, [draft(base, kept)], [(l) => weigh(l, 1, 60)]);
    expect(sets(m.doc).slice(0, 2).map((s) => s.actualWeightKg)).toEqual([47, 60]);
    expect(m.unsaved).toHaveLength(2);
  });

  it('the server holds an earlier save of the same tab whose reply never came: what was typed after it wins', () => {
    const base = started(5);
    const first = { ...weigh(base, 0, 10), revision: 6 };
    const kept = { ...weigh(addLogSet(first, first.blocks[0]!.exercises[0]!.id, makeId, T), 0, 100), revision: 6 };
    const m = mergeDrafts(first, [draft(base, kept, { sent: [first] })]);
    expect(sets(m.doc)[0]!.actualWeightKg).toBe(100);
    expect(sets(m.doc)).toHaveLength(sets(kept).length);
    expect(m.partial).toBe(false);
  });

  it('another tab\'s save of the same revision is not taken for the tab\'s own', () => {
    const base = started(5);
    const first = { ...weigh(base, 0, 10), revision: 6 };
    const theirs = { ...weigh(base, 0, 55), revision: 6 };
    const m = mergeDrafts(theirs, [draft(base, { ...weigh(base, 0, 100), revision: 6 }, { sent: [first] })]);
    expect(sets(m.doc)[0]!.actualWeightKg).toBe(55);
    expect(m.partial).toBe(true);
  });

  it('merges nothing once the session ended, or from a copy newer than the server, or with no changes', () => {
    const base = started(5);
    const kept = weigh(base, 0, 47);
    expect(mergeDrafts({ ...base, status: 'discarded' }, [draft(base, kept)]).restored).toBe(false);
    expect(mergeDrafts({ ...base, revision: 3 }, [draft(base, kept)]).restored).toBe(false);
    expect(mergeDrafts(base, [draft(base, base)]).restored).toBe(false);
    expect(mergeDrafts(base, [draft(base, kept)], []).doc).not.toBe(base);
  });
});

describe('which kept copies count', () => {
  const base = started(5);
  const kept = weigh(base, 0, 47);

  it('only this coach\'s, for this session, and no older than two days', () => {
    const mine = draft(base, kept);
    const other = draft(base, kept, { userId: 'coach-2', tabId: 'tab-b' });
    const old = draft(base, kept, { tabId: 'tab-c', savedAt: NOW - DRAFT_MAX_AGE_MS - 1 });
    const elsewhere = draft(started(5), started(6), { tabId: 'tab-d' });
    const got = usableDrafts([stored(mine), stored(other), stored(old), stored(elsewhere)], { logId: base.id, userId: COACH, now: NOW });
    expect(got.map((d) => d.tabId)).toEqual(['tab-a']);
  });

  it('oldest first, from every tab', () => {
    const a = draft(base, kept, { tabId: 'a', savedAt: NOW - 10 });
    const b = draft(base, kept, { tabId: 'b', savedAt: NOW - 500 });
    expect(usableDrafts([stored(a), stored(b)], { logId: base.id, userId: COACH, now: NOW }).map((d) => d.tabId)).toEqual(['b', 'a']);
  });

  it('pruning on load drops broken, other coaches\' and old copies, and keeps the rest', () => {
    const mine = stored(draft(base, kept));
    const other = stored(draft(base, kept, { userId: 'coach-2', tabId: 'x' }));
    const old = stored(draft(base, kept, { tabId: 'y', savedAt: NOW - DRAFT_MAX_AGE_MS - 1 }));
    const broken = { key: draftKey(base.id, 'z'), raw: 'not json' };
    const unrelated = { key: 'something-else', raw: 'x' };
    expect(staleDraftKeys([mine, other, old, broken, unrelated], { userId: COACH, now: NOW }).sort()).toEqual([other.key, old.key, broken.key].sort());
  });

  it('reads back what it wrote; refuses the old format', () => {
    const d = draft(base, kept);
    expect(decodeDraft(encodeDraft(d))).toEqual(d);
    const withSent = draft(base, kept, { sent: [base] });
    expect(decodeDraft(encodeDraft(withSent))).toEqual(withSent);
    expect(decodeDraft(JSON.stringify({ v: 2, ...d, sent: ['junk'] }))).toEqual(d);
    expect(decodeDraft(JSON.stringify({ base: 1, doc: kept }))).toBeNull();
    expect(decodeDraft(null)).toBeNull();
  });
});

// What the database hands back, built the way loadLog reads it (LogTreeRow -> logRowToDoc), not a copy of what was sent:
// times as "+00:00", optional cardio fields as null, per-side flags and the exercise's library name added.
const pgTime = (t: string | null) => (t === null ? null : t.replace('Z', '+00:00'));
function asServer(d: WorkoutLogDoc, over: { lastActivityAt?: string } = {}): WorkoutLogDoc {
  const row: LogTreeRow = {
    id: d.id,
    workout_id: d.workoutId,
    name: d.name,
    status: d.status,
    started_at: pgTime(d.startedAt)!,
    finished_at: pgTime(d.finishedAt),
    last_activity_at: pgTime(over.lastActivityAt ?? d.lastActivityAt)!,
    auto_finished: d.autoFinished,
    revision: d.revision,
    notes: d.notes,
    log_blocks: d.blocks.map((b, bi) => ({
      id: b.id,
      position: bi,
      kind: b.kind,
      section_id: b.sectionId,
      section_name: null,
      picked_exercise_id: b.pickedExerciseId,
      log_exercises: b.exercises.map((e, ei) => ({
        id: e.id,
        position: ei,
        exercise_id: e.exerciseId,
        planned_workout_exercise_id: e.plannedWorkoutExerciseId,
        swapped_from_exercise_id: e.swappedFromExerciseId,
        note: e.note,
        tracking_type: e.trackingType,
        each_side: e.eachSide ?? false,
        weight_per_side: e.weightPerSide ?? false,
        tempo: e.tempo ?? null,
        swapped_from: e.swappedFrom ?? null,
        exercises: { name: 'Library squat', tracking_type: 'weight_reps', per_side: 'no' },
        log_sets: e.sets.map((x, si) => ({
          id: x.id,
          position: si,
          set_type: x.setType,
          target_reps_min: x.target.repsMin,
          target_reps_max: x.target.repsMax,
          target_weight_kg: x.target.weightKg === null ? null : String(x.target.weightKg),
          target_duration_s: x.target.durationS,
          target_distance_m: x.target.distanceM,
          target_incline_pct: x.target.inclinePct ?? null,
          target_level: x.target.level ?? null,
          to_failure: x.target.toFailure,
          rest_seconds: x.target.restSeconds,
          actual_reps: x.actualReps,
          actual_weight_kg: x.actualWeightKg === null ? null : String(x.actualWeightKg),
          actual_duration_s: x.actualDurationS,
          actual_distance_m: x.actualDistanceM,
          actual_incline_pct: x.actualInclinePct ?? null,
          actual_level: x.actualLevel ?? null,
          completed_at: pgTime(x.completedAt),
        })),
      })),
    })),
  };
  return logRowToDoc(row);
}

const ticked = (l: WorkoutLogDoc) => completeSet(weigh(l, 0, 47), sets(l)[0]!.id, '2026-11-10T10:03:00.000Z');

describe('ownSaveLanded', () => {
  it('a session started here, with a ticked set: the real server copy counts as our own save', () => {
    const sent = ticked(started(5));
    expect(ownSaveLanded(asServer(sent), sent)).toBe(true);
  });

  it('a reopened session (read from the server first), edited and ticked: also our own save', () => {
    const reopened = asServer(started(5));
    const sent = ticked(reopened);
    expect(ownSaveLanded(asServer(sent), sent)).toBe(true);
  });

  it('ignores the server stamping its own activity time', () => {
    const sent = ticked(started(5));
    expect(ownSaveLanded(asServer(sent, { lastActivityAt: '2026-11-10T10:05:00.000Z' }), sent)).toBe(true);
  });

  it('is false when another tab saved the same revision with different numbers', () => {
    const base = started(4);
    const sent = weigh(base, 0, 47);
    const other = weigh(base, 0, 52);
    expect(sent.revision).toBe(other.revision);
    expect(ownSaveLanded(asServer(other), sent)).toBe(false);
  });

  it('is false for a different tick instant, a later revision, or a different note or status', () => {
    const base = started(5);
    const sent = ticked(base);
    const otherTick = completeSet(weigh(base, 0, 47), sets(base)[0]!.id, '2026-11-10T10:04:00.000Z');
    expect(otherTick.revision).toBe(sent.revision);
    expect(ownSaveLanded(asServer(otherTick), sent)).toBe(false);
    expect(ownSaveLanded({ ...asServer(sent), revision: sent.revision + 1 }, sent)).toBe(false);
    expect(ownSaveLanded({ ...asServer(sent), notes: 'client note' }, sent)).toBe(false);
    expect(ownSaveLanded({ ...asServer(sent), status: 'completed' }, sent)).toBe(false);
  });

  it('an exercise added with "+ Exercise" (no tempo key) and an undone swap (swappedFrom null) are our own save', () => {
    const pick = { id: '00000000-0000-4000-8000-0000000000aa', name: 'Pushups', trackingType: 'weight_reps' as const };
    const added = addLogExercise(started(5), pick, makeId, '2026-11-10T10:02:00.000Z');
    expect(ownSaveLanded(asServer(added), added)).toBe(true);
    const base = started(5);
    const exId = base.blocks[0]!.exercises[0]!.id;
    const swapped = swapLogExercise(base, exId, pick, '2026-11-10T10:02:00.000Z');
    expect(swapped.blocks[0]!.exercises[0]!.swappedFrom).toBeTruthy();
    expect(ownSaveLanded(asServer(swapped), swapped)).toBe(true);
    const undone = undoSwapLogExercise(swapped, exId, '2026-11-10T10:03:00.000Z');
    expect(undone.blocks[0]!.exercises[0]!.swappedFrom).toBeNull();
    expect(ownSaveLanded(asServer(undone), undone)).toBe(true);
  });

  it('null is not 0, and a removed set, a changed order or a swap still make it a different copy', () => {
    const base = addLogSet(started(5), started(5).blocks[0]!.exercises[0]!.id, makeId, T);
    const exId = base.blocks[0]!.exercises[0]!.id;
    const server = asServer(base);
    const zeroed = { ...base, blocks: base.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((x, i) => (i === 0 ? { ...x, actualWeightKg: 0 } : x)) })) })) };
    expect(ownSaveLanded(server, zeroed)).toBe(false);
    expect(ownSaveLanded(server, removeLogSet(base, exId, sets(base)[0]!.id, T))).toBe(false);
    const reordered = { ...base, blocks: base.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, sets: [...e.sets].reverse() })) })) };
    expect(ownSaveLanded(server, reordered)).toBe(false);
    const pick = { id: '00000000-0000-4000-8000-0000000000bb', name: 'Pushups', trackingType: 'weight_reps' as const };
    const swapped = swapLogExercise(base, exId, pick, T);
    expect(ownSaveLanded(server, { ...swapped, revision: base.revision })).toBe(false);
  });
});
