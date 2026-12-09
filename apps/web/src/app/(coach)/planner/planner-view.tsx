'use client';

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  errorMessage,
  isProgramCopy,
  plannerColumn,
  programCopyName,
  programWeekDays,
  repeatedExerciseIds,
  replaceExercise,
  setSetsAndReps,
  setsAndRepsError,
  setsAndRepsOf,
  type ExercisePick,
  type PlannerRow,
  type UnitsLike,
  type WorkoutDoc,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { ExercisePicker } from '@/components/workout-builder/exercise-picker';
import { saveWorkout } from '../workouts/actions';
import { saveOnlyThisProgram } from './actions';
import programStyles from '../programs/programs.module.css';
import styles from './planner.module.css';

export type PlannerProgram = { id: string; name: string; weeks: number };
export type PlannerSlot = { id: string; week: number; day: number; position: number; workoutId: string; workoutName: string };

type Props = {
  mode: 'picked' | 'program';
  library: { id: string; name: string }[];
  programs: PlannerProgram[];
  program: PlannerProgram | null;
  week: number;
  slots: PlannerSlot[];
  picked: string[];
  docs: Record<string, WorkoutDoc>;
  units: UnitsLike;
  workspaceId: string;
  pickedMax: number;
};

/** One column on screen: a picked workout, a program day's workout, or a rest day. */
type Column = { key: string; label: string | null; workoutId: string | null; removable: boolean };
/** The row being edited in place: which column (a workout can be on two days) and which exercise. */
type Editing = { column: string; workoutId: string; row: PlannerRow };
type Asking = { workoutId: string };

const href = (q: Record<string, string>) => `/planner?${new URLSearchParams(q).toString()}`;

/**
 * The Planner (Library > Planner): whole workouts side by side, repeats marked. Tap an exercise to edit it in place
 * (swap it, or its sets × reps); a column with changes shows Save. In a program week, Save asks every time whether the
 * change is for this program only or also for the Library workout (coach, 8 Dec).
 */
export function PlannerView({ mode, library, programs, program, week, slots, picked, docs, units, workspaceId, pickedMax }: Props) {
  const router = useRouter();
  const [navigating, startNav] = useTransition();
  // Changes not saved yet, per workout (the same workout on two days shows the same change).
  const [drafts, setDrafts] = useState<Record<string, WorkoutDoc>>({});
  const [editing, setEditing] = useState<Editing | null>(null);
  const [swapping, setSwapping] = useState<Editing | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [markRepeats, setMarkRepeats] = useState(true);
  const [showLoad, setShowLoad] = useState(true);

  const docOf = (workoutId: string | null) => (workoutId ? (drafts[workoutId] ?? docs[workoutId] ?? null) : null);

  const columns: Column[] = useMemo(() => {
    if (mode === 'program') {
      if (!program) return [];
      return programWeekDays(slots, week).flatMap((day, i): Column[] =>
        day.length === 0
          ? [{ key: `rest-${i + 1}`, label: `Day ${i + 1}`, workoutId: null, removable: false }]
          : day.map((s) => ({ key: s.id, label: `Day ${i + 1}`, workoutId: s.workoutId, removable: false })),
      );
    }
    return picked.map((id) => ({ key: id, label: null, workoutId: id, removable: true }));
  }, [mode, program, slots, week, picked]);

  const shownDocs = columns.map((c) => docOf(c.workoutId)).filter((d): d is WorkoutDoc => d !== null);
  const repeats = repeatedExerciseIds(shownDocs);

  function go(to: string) {
    setEditing(null);
    startNav(() => router.replace(to, { scroll: false }));
  }

  function applyDraft(workoutId: string, next: WorkoutDoc) {
    setDrafts((d) => ({ ...d, [workoutId]: next }));
  }

  function discard(workoutId: string) {
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => id !== workoutId)));
    if (editing?.workoutId === workoutId) setEditing(null);
  }

  async function save(workoutId: string, scope: 'library' | 'program') {
    const doc = drafts[workoutId];
    if (!doc) return;
    setSaving(workoutId);
    setStatus('Saving…');
    let message: string;
    if (scope === 'program' && program) {
      const out = await saveOnlyThisProgram({ programId: program.id, doc });
      message = out.ok ? `Saved for this program as “${out.name}”. The Library workout didn’t change.` : errorMessage(out.code);
      if (!out.ok) return finish(message);
    } else {
      const out = await saveWorkout(doc);
      message = out.ok ? `Saved “${doc.name}” in the Library.` : errorMessage(out.code);
      if (!out.ok) return finish(message);
    }
    discard(workoutId);
    finish(message);
    startNav(() => router.refresh());
  }

  function finish(message: string) {
    setSaving(null);
    setStatus(message);
  }

  function onSave(workoutId: string) {
    setEditing(null);
    // A program week asks every time; picked workouts are Library workouts, so their Save is the Library save.
    if (mode === 'program' && program) setAsking({ workoutId });
    else void save(workoutId, 'library');
  }

  const pickedSet = new Set(picked);

  return (
    <div className={styles.view} aria-busy={navigating || undefined}>
      <div className={styles.toolbar}>
        <div role="group" aria-label="What to compare" className={styles.seg}>
          <Link
            href={href(picked.length ? { w: picked.join(',') } : {})}
            className={styles.segItem}
            aria-current={mode === 'picked' ? 'page' : undefined}
            data-ph-capture-attribute-label="planner_mode_picked"
          >
            Picked workouts
          </Link>
          <Link
            href={href(program ? { program: program.id, week: String(week) } : { mode: 'program' })}
            className={styles.segItem}
            aria-current={mode === 'program' ? 'page' : undefined}
            data-ph-capture-attribute-label="planner_mode_program"
          >
            Program week
          </Link>
        </div>
        {mode === 'picked' ? (
          <AddWorkout
            library={library.filter((w) => !pickedSet.has(w.id))}
            full={picked.length >= pickedMax}
            pickedMax={pickedMax}
            onAdd={(id) => go(href({ w: [...picked, id].join(',') }))}
          />
        ) : (
          <ProgramControls programs={programs} program={program} week={week} onGo={go} />
        )}
        <div className={styles.toggles}>
          <button type="button" className={styles.toggle} aria-pressed={markRepeats} onClick={() => setMarkRepeats((v) => !v)}>
            <span className={styles.toggleDot} aria-hidden="true" />
            Mark repeats
          </button>
          <button type="button" className={styles.toggle} aria-pressed={showLoad} onClick={() => setShowLoad((v) => !v)}>
            Show load
          </button>
          {mode === 'picked' && picked.length > 0 ? (
            <Button variant="secondary" size="compact" onClick={() => go('/planner')}>
              Clear all
            </Button>
          ) : null}
        </div>
      </div>
      <p role="status" className={styles.status}>
        {status}
      </p>

      {columns.length === 0 ? (
        <p className={styles.empty}>
          {mode === 'picked'
            ? 'Add workouts from the search box to see them side by side.'
            : programs.length === 0
              ? 'You have no programs yet.'
              : 'Pick a program to see one of its weeks, day by day.'}
        </p>
      ) : (
        <div className={cx(styles.columns, mode === 'program' && styles.weekColumns)} aria-label={mode === 'program' ? `Week ${week}` : 'Picked workouts'} role="region" tabIndex={0}>
          {columns.map((c) => {
            const doc = docOf(c.workoutId);
            const dirty = c.workoutId !== null && drafts[c.workoutId] !== undefined;
            return (
              <WorkoutColumn
                key={c.key}
                column={c}
                doc={doc}
                dirty={dirty}
                saving={saving !== null && saving === c.workoutId}
                units={units}
                repeats={markRepeats ? repeats : null}
                showLoad={showLoad}
                editing={editing?.column === c.key ? editing : null}
                programHref={program ? `/programs/${program.id}?week=${week}` : null}
                onEdit={(row) => c.workoutId && setEditing({ column: c.key, workoutId: c.workoutId, row })}
                onStopEdit={() => setEditing(null)}
                onApply={(next) => c.workoutId && applyDraft(c.workoutId, next)}
                onSwap={(e) => setSwapping(e)}
                onRemove={() => go(picked.length > 1 ? href({ w: picked.filter((id) => id !== c.workoutId).join(',') }) : '/planner')}
                onSave={() => c.workoutId && onSave(c.workoutId)}
                onDiscard={() => c.workoutId && discard(c.workoutId)}
              />
            );
          })}
        </div>
      )}
      {mode === 'picked' && columns.length > 0 ? (
        <p className={styles.legend}>
          <span className={styles.repeatDot} aria-hidden="true" /> Marked exercises are in more than one column. Tap any exercise to edit it here.
        </p>
      ) : null}

      {swapping ? (
        <ExercisePicker
          title={`Swap ${swapping.row.name}`}
          workspaceId={workspaceId}
          multiple={false}
          exclude={[swapping.row.exerciseId]}
          onClose={() => setSwapping(null)}
          onPick={([pick]: ExercisePick[]) => {
            const base = docOf(swapping.workoutId);
            if (pick && base) {
              applyDraft(swapping.workoutId, replaceExercise(base, swapping.row.blockId, swapping.row.key, pick));
              setEditing(null);
            }
            setSwapping(null);
          }}
        />
      ) : null}

      {asking && program ? (
        <SavePrompt
          name={docOf(asking.workoutId)?.name ?? ''}
          programName={program.name}
          onClose={() => setAsking(null)}
          onChoose={(scope) => {
            const id = asking.workoutId;
            setAsking(null);
            void save(id, scope);
          }}
        />
      ) : null}
    </div>
  );
}

/** "Add a workout…": a search box over the Library with the matches listed under it. */
function AddWorkout({ library, full, pickedMax, onAdd }: { library: { id: string; name: string }[]; full: boolean; pickedMax: number; onAdd: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const listId = useId();
  const hintId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const matches = library.filter((w) => w.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div ref={wrapRef} className={styles.add}>
      <input
        type="search"
        className={styles.search}
        placeholder="Add a workout…"
        aria-label="Add a workout"
        aria-controls={listId}
        aria-describedby={full ? hintId : undefined}
        aria-disabled={full || undefined}
        readOnly={full}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(!full)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {full ? (
        <span id={hintId} className={styles.hint}>
          Up to {pickedMax} workouts. Remove one to add another.
        </span>
      ) : null}
      {open && !full ? (
        <ul id={listId} className={styles.matches} aria-label="Workouts to add">
          {matches.length === 0 ? <li className={styles.noMatch}>No workouts match.</li> : null}
          {matches.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                className={styles.match}
                onClick={() => {
                  setQ('');
                  setOpen(false);
                  onAdd(w.id);
                }}
              >
                {w.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Program week: which program, ‹ Week N of M ›, and back to the program page. */
function ProgramControls({ programs, program, week, onGo }: { programs: PlannerProgram[]; program: PlannerProgram | null; week: number; onGo: (to: string) => void }) {
  const pickId = useId();
  return (
    <div className={styles.programControls}>
      <label htmlFor={pickId} className={styles.visuallyHidden}>
        Program
      </label>
      <select
        id={pickId}
        className={styles.select}
        value={program?.id ?? ''}
        onChange={(e) => onGo(e.target.value ? href({ program: e.target.value, week: '1' }) : href({ mode: 'program' }))}
      >
        <option value="">Pick a program…</option>
        {programs.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {program ? (
        <>
          <div className={styles.weekStep}>
            <Button
              variant="secondary"
              size="compact"
              aria-label="Previous week"
              aria-disabled={week <= 1 || undefined}
              onClick={() => week > 1 && onGo(href({ program: program.id, week: String(week - 1) }))}
            >
              ‹
            </Button>
            <b className={styles.weekLabel}>
              Week {week} of {program.weeks}
            </b>
            <Button
              variant="secondary"
              size="compact"
              aria-label="Next week"
              aria-disabled={week >= program.weeks || undefined}
              onClick={() => week < program.weeks && onGo(href({ program: program.id, week: String(week + 1) }))}
            >
              ›
            </Button>
          </div>
          <ButtonLink href={`/programs/${program.id}`} variant="quiet" size="compact">
            Back to program
          </ButtonLink>
        </>
      ) : null}
    </div>
  );
}

function WorkoutColumn({
  column,
  doc,
  dirty,
  saving,
  units,
  repeats,
  showLoad,
  editing,
  programHref,
  onEdit,
  onStopEdit,
  onApply,
  onSwap,
  onRemove,
  onSave,
  onDiscard,
}: {
  column: Column;
  doc: WorkoutDoc | null;
  dirty: boolean;
  saving: boolean;
  units: UnitsLike;
  repeats: Set<string> | null;
  showLoad: boolean;
  editing: Editing | null;
  programHref: string | null;
  onEdit: (row: PlannerRow) => void;
  onStopEdit: () => void;
  onApply: (next: WorkoutDoc) => void;
  onSwap: (e: Editing) => void;
  onRemove: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const titleId = useId();
  if (!doc) {
    return (
      <section className={cx(styles.column, styles.restColumn)} aria-labelledby={titleId}>
        <header className={styles.columnHead}>
          {column.label ? <span className={styles.dayLabel}>{column.label}</span> : null}
          <h2 id={titleId} className={styles.columnTitle}>
            Rest
          </h2>
        </header>
        {programHref ? (
          <p className={styles.restNote}>
            <Link href={programHref}>Add a workout on the program page</Link>
          </p>
        ) : null}
      </section>
    );
  }
  const col = plannerColumn(doc, units);
  return (
    <section className={cx(styles.column, dirty && styles.columnDirty)} aria-labelledby={titleId}>
      <header className={styles.columnHead}>
        {column.label ? <span className={styles.dayLabel}>{column.label}</span> : null}
        <h2 id={titleId} className={styles.columnTitle}>
          {doc.name}
        </h2>
        <span className={styles.meta}>
          {col.exercises} {col.exercises === 1 ? 'exercise' : 'exercises'} · {col.sets} {col.sets === '1' ? 'set' : 'sets'}
        </span>
        {column.removable ? (
          <button type="button" className={styles.remove} aria-label={`Remove ${doc.name}`} onClick={onRemove}>
            <span aria-hidden="true">×</span>
          </button>
        ) : null}
      </header>
      {col.sections.map((s) => (
        <div key={s.key} role="group" aria-label={s.name ?? undefined}>
          {s.name ? <div className={styles.sectionLabel}>{s.name}</div> : null}
          <ul className={styles.rows}>
            {s.rows.map((r) => {
              const repeated = repeats?.has(r.exerciseId) ?? false;
              if (editing?.row.key === r.key) {
                return (
                  <li key={r.key} className={styles.editRow}>
                    <RowEditor
                      row={r}
                      doc={doc}
                      onApply={(next) => {
                        onApply(next);
                        onStopEdit();
                      }}
                      onCancel={onStopEdit}
                      onSwap={() => onSwap(editing)}
                    />
                  </li>
                );
              }
              return (
                <li key={r.key} className={cx(styles.row, repeated && styles.repeat)}>
                  <button type="button" className={styles.rowButton} onClick={() => onEdit(r)} aria-label={`${r.name}, ${r.prescription}${showLoad && r.load ? `, ${r.load}` : ''}${repeated ? ', also in another column' : ''}. Edit`}>
                    <span className={styles.rowName}>
                      {r.name}
                      {repeated ? <span className={styles.repeatDot} aria-hidden="true" /> : null}
                    </span>
                    <span className={styles.rowPrescription}>
                      <strong>{r.prescription}</strong>
                      {showLoad && r.load ? ` · ${r.load}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {dirty ? (
        <footer className={styles.columnFoot}>
          <span className={styles.unsaved}>Not saved yet</span>
          <div className={styles.footActions}>
            <Button variant="secondary" size="compact" onClick={onDiscard} aria-disabled={saving || undefined}>
              Discard
            </Button>
            <Button size="compact" onClick={() => !saving && onSave()} aria-busy={saving || undefined} data-ph-capture-attribute-label="planner_save">
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </footer>
      ) : null}
    </section>
  );
}

/** The in-place edit of one exercise: sets × reps (when it has reps), Swap, Done and Cancel. */
function RowEditor({ row, doc, onApply, onCancel, onSwap }: { row: PlannerRow; doc: WorkoutDoc; onApply: (next: WorkoutDoc) => void; onCancel: () => void; onSwap: () => void }) {
  const exercise = doc.blocks.find((b) => b.id === row.blockId)?.exercises.find((e) => e.id === row.key);
  const start = exercise ? setsAndRepsOf(exercise) : { sets: 1, reps: '' };
  const [sets, setSets] = useState(String(start.sets));
  const [reps, setReps] = useState(start.reps);
  const [tried, setTried] = useState(false);
  const setsId = useId();
  const repsId = useId();
  const errorId = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    firstRef.current?.focus();
  }, []);
  const error = row.repsEditable ? setsAndRepsError(Number(sets), reps) : null;
  function done() {
    setTried(true);
    if (!row.repsEditable) return onCancel();
    if (error !== null) return;
    onApply(setSetsAndReps(doc, row.blockId, row.key, { sets: Number(sets), reps }, () => crypto.randomUUID()));
  }
  return (
    <div
      role="group"
      aria-label={`Edit ${row.name}`}
      className={styles.editor}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          done();
        }
      }}
    >
      <span className={styles.rowName}>{row.name}</span>
      {row.repsEditable ? (
        <div className={styles.fields}>
          <label htmlFor={setsId} className={styles.fieldLabel}>
            Sets
          </label>
          <input
            ref={firstRef}
            id={setsId}
            className={styles.field}
            inputMode="numeric"
            value={sets}
            onChange={(e) => setSets(e.target.value.replace(/[^0-9]/g, ''))}
            aria-invalid={tried && error?.startsWith('Sets') ? true : undefined}
            aria-describedby={tried && error ? errorId : undefined}
          />
          <span aria-hidden="true">×</span>
          <label htmlFor={repsId} className={styles.fieldLabel}>
            Reps
          </label>
          <input
            id={repsId}
            className={styles.field}
            inputMode="text"
            value={reps}
            placeholder="8-10"
            onChange={(e) => setReps(e.target.value)}
            aria-invalid={tried && error?.startsWith('Reps') ? true : undefined}
            aria-describedby={tried && error ? errorId : undefined}
          />
        </div>
      ) : (
        <span className={styles.rowPrescription}>{row.prescription}</span>
      )}
      {tried && error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
      <div className={styles.editorActions}>
        <Button variant="secondary" size="compact" onClick={onSwap} data-ph-capture-attribute-label="planner_swap">
          Swap exercise
        </Button>
        <Button variant="quiet" size="compact" onClick={onCancel}>
          Cancel
        </Button>
        {row.repsEditable ? (
          <Button size="compact" onClick={done}>
            Done
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** On every Save in a program week: this program only, or the Library workout too (coach, 8 Dec). */
function SavePrompt({ name, programName, onClose, onChoose }: { name: string; programName: string; onClose: () => void; onChoose: (scope: 'library' | 'program') => void }) {
  return (
    <AdaptiveDialog
      historyId="planner-save"
      title={`Save changes to “${name}”?`}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Keep editing
        </Button>
      }
    >
      <div className={styles.choices}>
        <button type="button" className={programStyles.bigChoice} onClick={() => onChoose('program')} data-ph-capture-attribute-label="planner_save_program">
          <span className={programStyles.bigChoiceTitle}>Only this program</span>
          <span className={programStyles.bigChoiceSub}>
            Every day in {programName} that uses it gets these changes, as “{isProgramCopy(name, programName) ? name : programCopyName(name, programName)}”. The Library workout stays as it is.
          </span>
        </button>
        <button type="button" className={cx(programStyles.bigChoice, programStyles.bigChoiceAlt)} onClick={() => onChoose('library')} data-ph-capture-attribute-label="planner_save_library">
          <span className={programStyles.bigChoiceTitle}>Also update the Library workout</span>
          <span className={programStyles.bigChoiceSub}>Changes “{name}” in your Library, and everywhere else it is used.</span>
        </button>
      </div>
    </AdaptiveDialog>
  );
}
