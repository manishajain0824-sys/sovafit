import type { ChangeEvent } from 'react';
import {
  distanceUnitFor,
  formatClock,
  formatLogSetTarget,
  fromMeters,
  addedLabel,
  amrapLabel,
  amrapSetDone,
  amrapSummaryCards,
  hasOwnReps,
  isAmrap,
  roundsText,
  kgToInput,
  liveExercises,
  needsPick,
  sectionRuns,
  loggedWeightEach,
  showsWeightPerSide,
  substituteStatus,
  formatResult,
  weightUnitLabel,
  targetFieldsFor,
  toTrackingType,
  isCardio,
  type LogSetDoc,
  type TrackingType,
  type WeightOpts,
  type WorkoutLogDoc,
  type UnitsLike,
  weightUnitOf,
} from '@caltracker/shared';
import { Chip } from '@/components/ui';
import { useWeightEachIds } from '@/components/weight-each';
import styles from './log.module.css';

const hasField = (t: TrackingType, f: 'weight' | 'reps' | 'duration' | 'distance') =>
  targetFieldsFor(toTrackingType(t)).includes(f);

/** What a set's boxes hold while the coach corrects, as the text typed. Keys that don't apply to the exercise are absent. */
export type SetDraft = { reps?: string; weight?: string; time?: string; distance?: string };
export type Drafts = Record<string, SetDraft>;

/** The boxes' starting text for a set, in the coach's units. */
export function draftFor(set: LogSetDoc, trackingType: TrackingType, units: UnitsLike): SetDraft {
  const reps = set.actualReps === null ? '' : String(set.actualReps);
  const weight = set.actualWeightKg === null ? '' : String(kgToInput(set.actualWeightKg, weightUnitOf(units)));
  const time = set.actualDurationS === null ? '' : formatClock(set.actualDurationS);
  const distance = set.actualDistanceM === null ? '' : String(fromMeters(set.actualDistanceM, distanceUnitFor(units)));
  const fields = targetFieldsFor(toTrackingType(trackingType));
  return {
    ...(fields.includes('weight') ? { weight } : {}),
    ...(fields.includes('reps') ? { reps } : {}),
    ...(fields.includes('duration') ? { time } : {}),
    ...(fields.includes('distance') ? { distance } : {}),
  };
}

function actualText(s: LogSetDoc, t: TrackingType, units: UnitsLike, opts: WeightOpts = {}): string {
  const values = {
    reps: s.actualReps,
    weightKg: s.actualWeightKg,
    durationS: s.actualDurationS,
    distanceM: s.actualDistanceM,
    inclinePct: s.actualInclinePct ?? null,
    level: s.actualLevel ?? null,
  };
  return formatResult(values, t, units, opts) ?? '–';
}

/**
 * The planned set in the same words as the actual one ("80 kg × 8"), so the two columns compare at a glance. A range
 * or "to failure" can't be said that way, so it keeps the plan's own wording ("8–10 reps · 80 kg").
 */
export function plannedText(t: LogSetDoc['target'], trackingType: TrackingType, units: UnitsLike, opts: WeightOpts = {}): string {
  const single = t.repsMin !== null && (t.repsMax === null || t.repsMax === t.repsMin);
  if (!t.toFailure && (single || t.repsMin === null)) {
    const same = formatResult(
      { reps: t.repsMin, weightKg: t.weightKg, durationS: t.durationS, distanceM: t.distanceM, inclinePct: t.inclinePct ?? null, level: t.level ?? null },
      trackingType,
      units,
      opts,
    );
    if (same) return same;
  }
  return formatLogSetTarget(t, trackingType, units, opts);
}

/**
 * A workout or exercise note, labelled so the coach knows who wrote it: "Client's note" for one typed on the phone; for
 * a session the coach logged, `caption` says so ("Session note", "Note on Barbell Squat").
 */
export function ClientNote({ text, label = "Client's note", caption = "Client's note" }: { text: string | null; label?: string; caption?: string }) {
  const body = text?.trim();
  if (!body) return null;
  return (
    <figure className={styles.clientNote} aria-label={label}>
      <figcaption className={styles.clientNoteLabel}>{caption}</figcaption>
      <blockquote className={styles.clientNoteBody}>{body}</blockquote>
    </figure>
  );
}

/** "W" / "D" beside the set number (head coach feedback, 8 Dec: "1 · warm-up" wrapped), named in full on hover and to screen readers. */
function SetTypeTag({ type }: { type: LogSetDoc['setType'] }) {
  if (type !== 'warmup' && type !== 'drop') return null;
  const name = type === 'warmup' ? 'Warm-up' : 'Drop set';
  return (
    <abbr className={styles.setTag} title={name} aria-label={name}>
      {type === 'warmup' ? 'W' : 'D'}
    </abbr>
  );
}

function ExerciseHeading({ level, children }: { level: 3 | 4; children: string }) {
  return level === 4 ? <h4 className={styles.exerciseName}>{children}</h4> : <h3 className={styles.exerciseName}>{children}</h3>;
}

type Edit = { drafts: Drafts; onChange: (setId: string, patch: SetDraft) => void };

/** A logged AMRAP, read-only: the rounds, each exercise's stored total (never rounds x target) and the round times. */
function AmrapResult({ log, block, level }: { log: WorkoutLogDoc; block: WorkoutLogDoc['blocks'][number]; level: 3 | 4 }) {
  const done = amrapSetDone(block);
  const label = [amrapLabel(block), block.amrap?.name].filter(Boolean).join(' · ');
  const times = amrapSummaryCards({ ...log, blocks: [block] }, [])[0]?.times ?? [];
  const timed = times.some((t) => t.time !== '–');
  return (
    <section className={styles.exercise}>
      <header className={styles.exerciseHead}>
        <ExerciseHeading level={level}>{label}</ExerciseHeading>
      </header>
      <p className={styles.pickLine}>
        {done ? `${roundsText(block.amrap?.rounds ?? 0)}${hasOwnReps(block) ? ' · own reps' : ''}` : 'Not done'}
      </p>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Exercise</th>
            <th scope="col">Per round</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {block.exercises.map((e) => {
            const set = e.sets[0];
            const planned = set ? (set.target.repsMin ?? set.target.repsMax) : null;
            return (
              <tr key={e.id} className={done ? undefined : styles.notDone}>
                <th scope="row">{e.exerciseName}</th>
                <td>{planned === null ? '–' : `${planned} reps`}</td>
                <td>{done ? `${set?.actualReps ?? 0} reps` : 'Not done'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {timed ? <p className={styles.options}>Round times: {times.map((t) => t.time).join(' · ')}</p> : null}
    </section>
  );
}

/**
 * One table per exercise: Set, Planned (the log's own snapshot of the target, so later edits to the plan never
 * change it), Actual. Sets that were not ticked are muted and say "Not done". With `edit`, the Actual cells are boxes.
 */
export function PlannedVsActual({
  log,
  units,
  swappedFrom,
  edit,
  byCoach = false,
}: {
  log: WorkoutLogDoc;
  units: UnitsLike;
  /** The coach logged it: an exercise note reads "Note on X" (the coach's), not "Client's note". */
  byCoach?: boolean;
  /** Names of the exercises that were swapped out, by exercise id. */
  swappedFrom: Readonly<Record<string, string>>;
  edit?: Edit | undefined;
}) {
  const distUnit = distanceUnitFor(units);
  const eachIds = useWeightEachIds();
  return (
    <div className={styles.runs}>
      {sectionRuns(log.blocks, log.sections).map((run) => (
        <div key={run.blockIndexes[0]} className={styles.run}>
          {/* Inside the "Planned vs. actual" <h2>: a section is an <h3> and its exercises <h4>; without one, <h3>. */}
          {run.section ? <h3 className={styles.runHeading}>{run.section.name}</h3> : null}
          <div className={styles.exercises}>
            {run.blockIndexes.flatMap((bi) => {
              const block = log.blocks[bi]!;
              if (isAmrap(block)) return [<AmrapResult key={block.id} log={log} block={block} level={run.section ? 4 : 3} />];
              if (needsPick(block)) {
                return [
                  <div key={block.id} className={styles.exercise}>
                    <p className={styles.pickLine}>Pick one · not done</p>
                    <p className={styles.options}>{block.exercises.map((e) => e.exerciseName).join(' · ')}</p>
                  </div>,
                ];
              }
              return liveExercises(block).map(({ exercise: ex }) => {
                // A coach-added substitute also points swappedFromExerciseId at the planned exercise; say it as a substitute
                // ("Doing the substitute" while the workout is going on, as the live view says it).
                const substitute = substituteStatus(ex, log.status !== 'in_progress');
                // Weight per side: every weight reads "/ side", the per-side number as logged.
                // A dumbbell or kettlebell exercise reads "8 lb each" instead (board WB4), as does an old one-bell log
                // saved per side (shared loggedWeightEach), like the phone.
                const side: WeightOpts = { weightPerSide: showsWeightPerSide(ex), weightEach: loggedWeightEach(eachIds.has(ex.exerciseId), ex), perSide: ex.perSide };
                const swapped =
                  !substitute && ex.swappedFromExerciseId ? (swappedFrom[ex.swappedFromExerciseId] ?? 'another exercise') : null;
                // Only a log that followed a plan (even one deleted since) has added exercises; an unplanned one is
                // all the client's own.
                const added = addedLabel(log, ex);
                // A planned exercise with no set ticked in a finished workout (head coach feedback, 8 Dec).
                const skipped = log.status === 'completed' && !added && ex.sets.every((x) => x.completedAt === null);
                return (
                  <section key={ex.id} className={styles.exercise}>
                    <header className={styles.exerciseHead}>
                      <ExerciseHeading level={run.section ? 4 : 3}>{ex.exerciseName}</ExerciseHeading>
                      {block.kind === 'choice' ? <Chip>Picked: {ex.exerciseName}</Chip> : null}
                      {substitute ? (
                        <Chip>
                          {substitute.text}: {ex.exerciseName} (planned {substitute.planned})
                        </Chip>
                      ) : null}
                      {swapped ? <Chip>Swapped from {swapped}</Chip> : null}
                      {added ? <Chip tone="info">{added}</Chip> : null}
                      {skipped ? <Chip tone="warning">Skipped</Chip> : null}
                    </header>
                    <ClientNote
                      text={ex.note}
                      {...(byCoach
                        ? { label: `Note on ${ex.exerciseName}`, caption: `Note on ${ex.exerciseName}` }
                        : { label: `Client's note on ${ex.exerciseName}` })}
                    />
                    <table className={styles.table} aria-label={ex.exerciseName}>
                      <thead>
                        <tr>
                          <th scope="col">{isCardio(ex.trackingType) ? '#' : 'Set'}</th>
                          <th scope="col">Planned</th>
                          <th scope="col">Actual</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ex.sets.map((set, i) => {
                          const done = set.completedAt !== null;
                          const draft = edit?.drafts[set.id];
                          const field = (key: keyof SetDraft, label: string, mode: 'numeric' | 'decimal' | 'text') => (
                            <input
                              className={styles.cellInput}
                              aria-label={`Set ${i + 1} ${label}`}
                              inputMode={mode}
                              value={draft?.[key] ?? ''}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => edit?.onChange(set.id, { [key]: e.target.value })}
                            />
                          );
                          return (
                            <tr key={set.id} className={done ? undefined : styles.notDone}>
                              <th scope="row">
                                {i + 1}
                                <SetTypeTag type={set.setType} />
                              </th>
                              <td>{plannedText(set.target, ex.trackingType, units, side)}</td>
                              <td>
                                {edit && draft ? (
                                  <span className={styles.inputs}>
                                    {hasField(ex.trackingType, 'weight') ? field('weight', `weight (${weightUnitLabel(units, side.weightPerSide, side.weightEach === true)})`, 'decimal') : null}
                                    {hasField(ex.trackingType, 'reps') ? field('reps', 'reps', 'numeric') : null}
                                    {hasField(ex.trackingType, 'duration') ? field('time', 'time (m:ss)', 'text') : null}
                                    {hasField(ex.trackingType, 'distance') ? field('distance', `distance (${distUnit})`, 'decimal') : null}
                                  </span>
                                ) : done ? (
                                  actualText(set, ex.trackingType, units, side)
                                ) : (
                                  'Not done'
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </section>
                );
              });
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
