'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  IsoDateSchema,
  assignSummary,
  canShare,
  shareWithSummary,
  copyDefaultDate,
  earliestProgramStart,
  filterClients,
  nextFreeDay,
  nextMonday,
  planStatus,
  type PlanStatus,
  programClashes,
  programStartError,
  scheduleDateError,
  workoutClashes,
} from '@caltracker/shared';
import { errorMessage, type IsoDate, type ProgramClash } from '@caltracker/shared';
import { useRouter } from 'next/navigation';
import {
  assignToClients,
  loadAssignTargets,
  type AssignClient,
  type AssignTargets,
  type ClientResult,
} from '@/app/(coach)/assign/actions';
import { formatShortDay } from '@/components/calendar/format';
import { isTouchScreen } from '@/components/calendar/show-dialog';
import { ReloadButton } from '@/components/reload-button';
import { initials } from '@/app/(coach)/clients/avatar';
import { cx } from '@/components/ui/cx';
import { AdaptiveDialog, Button, Chip, ErrorText, SearchBox, SearchEmpty, useSearchQuery, type AdaptiveDialogHandle, type ChipTone, type FieldError } from '@/components/ui';
import { failureCode, isStaleDeployError } from '@/lib/action-errors';
import { reloadAfterDeploy } from '@/lib/page-draft';
import { RestoredNote, usePageDraft } from '@/lib/use-page-draft';
import { useLocalToday } from '@/lib/local-today';
import calendar from '@/components/calendar/calendar.module.css';
import { prepareAssignSource, type AssignBlank } from '@/app/(coach)/assign/prepare-actions';
import { BlankExercisesPanel } from '@/components/workout-builder/blank-exercises-prompt';
import { QuickDayPicker, type QuickDayPickerHandle } from './quick-day-picker';
import styles from './assign.module.css';

export type AssignKind = 'workout' | 'program' | 'copy';
/** For a copy (Copy to… on a calendar workout), `date` is the workout's own day. */
type Source = { kind: AssignKind; id: string; name: string; date?: IsoDate };

/** The client's status chip: free (info), a missed workout (error, as on the Clients list) or something planned. */
const CHIP_TONE: Record<PlanStatus['kind'], ChipTone> = { nothing: 'info', missed: 'error', planned: 'neutral' };
const nameOf = (c: AssignClient) => `${c.firstName} ${c.lastName}`.trim() || 'Client';
const MAYBE_SENT = 'Check the calendars before assigning again: the first try may have gone through.';

/**
 * "Assign" on a library workout or program: opens the dialog, and after a full success closes it and says so in a
 * toast (a partial one keeps the dialog open with each client's answer).
 */
export function AssignButton({
  kind,
  id,
  name,
  compact = false,
  secondary = false,
}: {
  kind: 'workout' | 'program';
  id: string;
  name: string;
  compact?: boolean;
  /** An outlined "Assign" for an editor's header, where Save is the one main button (UI rules §4). */
  secondary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <>
      {compact ? (
        <Button variant="quiet" size="compact" aria-label={`Assign ${name}`} onClick={() => setOpen(true)} data-ph-capture-attribute-label="assign_open">
          Assign
        </Button>
      ) : secondary ? (
        <Button variant="secondary" aria-label={kind === 'workout' ? 'Assign workout' : 'Assign program'} onClick={() => setOpen(true)} data-ph-capture-attribute-label="assign_open" data-ph-safe="">
          Assign
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)} data-ph-capture-attribute-label="assign_open" data-ph-safe="">
          Assign {kind}
        </Button>
      )}
      {open ? (
        <AssignToClientsDialog
          source={{ kind, id, name }}
          onDone={(message) => {
            setOpen(false);
            setToast(message);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
      <div className={calendar.toastRegion} aria-live="polite">
        {toast ? (
          <div className={calendar.toast}>
            <span>{toast}</span>
            <button type="button" className={calendar.smallButton} onClick={() => setToast(null)}>
              Dismiss
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}

/**
 * Pick clients (current ones, searchable) and a day, then one "Assign" (or, for Copy to…, one "Copy"). A workout goes on today by default, or on
 * each client's next free day; a program starts next Monday by default (up to 7 days back is allowed, as on the
 * calendar). Days that already have workouts are listed first, and the button says "Add alongside": nothing already
 * there is replaced. Each client gets its own id per day, kept while the dialog is open, so a retry after a lost
 * answer never copies twice.
 */
export function AssignToClientsDialog({
  source,
  preselect = [],
  onDone,
  onClose,
}: {
  source: Source;
  /** Clients ticked to start with (Copy to… ticks the workout's own client). */
  preselect?: readonly string[];
  /** Every selected client got it: the summary to show. */
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const today = useLocalToday();
  const [touch] = useState(isTouchScreen);
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const titleId = useId();
  const listId = useId();
  const dateInputId = useId();
  const dayPicker = useRef<QuickDayPickerHandle>(null);
  const clashTitleId = useId();
  // A copy is placed like a single workout: one day per client.
  const isWorkout = source.kind !== 'program';
  const isCopy = source.kind === 'copy';
  const [targets, setTargets] = useState<AssignTargets | null>(null);
  const [loadError, setLoadError] = useState<ErrorCode | null>(null);
  const { query, setQuery, debounced } = useSearchQuery();
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(preselect));
  const [freeDay, setFreeDay] = useState(false);
  // "No day": the workout goes to each client's Any time list instead of a day (library workouts only).
  const [noDay, setNoDay] = useState(false);
  const verb = isCopy ? 'Copied' : source.kind === 'workout' && noDay ? 'Shared' : 'Assigned';
  const [initialDate] = useState<string>(() =>
    isCopy && source.date ? copyDefaultDate(source.date, today) : isWorkout ? today : nextMonday(today),
  );
  const [date, setDate] = useState<string>(initialDate);
  const [results, setResults] = useState<ReadonlyMap<string, ClientResult>>(new Map());
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const busy = useRef(false);
  // Board WB2: the source's exercises with no values, asked about once before assigning.
  const [blanks, setBlanks] = useState<AssignBlank[] | null>(null);
  const router = useRouter();
  // One id per client and day: retrying the same choice repeats it (the database copies once); another day gets a new one.
  const ids = useRef(new Map<string, string>());
  const idFor = (clientId: string, day: string) => {
    const key = `${clientId}|${day}`;
    let id = ids.current.get(key);
    if (!id) {
      id = crypto.randomUUID();
      ids.current.set(key, id);
    }
    return id;
  };

  useEffect(() => {
    let live = true;
    loadAssignTargets({ programId: isWorkout ? null : source.id })
      .then((t) => {
        if (live) setTargets(t);
      })
      .catch((e: unknown) => {
        if (live) setLoadError(failureCode(e, 'clients_load_failed'));
      });
    return () => {
      live = false;
    };
  }, [isWorkout, source.id]);

  const byClient = useMemo(() => {
    const m = new Map<string, { date: IsoDate; name: string; done: boolean }[]>();
    for (const s of targets?.scheduled ?? []) {
      const list = m.get(s.clientId) ?? [];
      list.push({ date: s.date, name: s.name, done: s.done });
      m.set(s.clientId, list);
    }
    return m;
  }, [targets]);

  const validDate = IsoDateSchema.safeParse(date).success;
  const share = source.kind === 'workout' && noDay;
  const useFreeDay = isWorkout && freeDay && !share;
  const dateError = useFreeDay || share
    ? null
    : !validDate
      ? 'Pick a date.'
      : isWorkout
        ? scheduleDateError(date, today)
        : programStartError(date, today);
  const dayFor = (clientId: string): IsoDate =>
    useFreeDay ? nextFreeDay(today, (byClient.get(clientId) ?? []).map((w) => w.date)) : date;
  // Who already has it in their Any time list (until it is taken back, done or not): the shared rule decides.
  const hasIt = (clientId: string) =>
    share && !canShare((targets?.shared ?? []).filter((x) => x.clientId === clientId).map((x) => ({ sourceWorkoutId: x.sourceWorkoutId })), source.id);
  const clashesFor = (clientId: string): ProgramClash[] => {
    if (dateError || share) return [];
    const existing = byClient.get(clientId) ?? [];
    if (isWorkout) return workoutClashes(dayFor(clientId), existing);
    return targets?.program ? programClashes(targets.program, date, existing) : [];
  };

  const clients = targets?.clients ?? [];
  // Next planned day, else a workout missed in the last week (pink, as the Clients list flags it), else Nothing planned.
  const planned = (clientId: string) => planStatus(today, byClient.get(clientId) ?? []);
  const shown = filterClients(clients, debounced);
  const assigned = (id: string) => results.get(id)?.ok === true;
  const chosen = clients.filter((c) => selected.has(c.id) && !assigned(c.id) && !hasIt(c.id));
  const clashing = chosen.map((c) => ({ client: c, clashes: clashesFor(c.id) })).filter((x) => x.clashes.length > 0);
  const missingProgram = !isWorkout && targets !== null && targets.program === null;

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setError(null);
  }

  async function assign(clientPicks: readonly string[] | null = null) {
    if (busy.current || chosen.length === 0 || dateError || missingProgram) return;
    busy.current = true;
    setPending(true);
    setError(null);
    // Board WB2 (not for Copy to…, a client's own workout): blank exercises ask once, blank sets fill themselves.
    let fillNote: string | null = null;
    if (!isCopy) {
      try {
        const prep = await prepareAssignSource({ kind: source.kind === 'program' ? 'program' : 'workout', id: source.id }, clientPicks);
        if (!prep.ok) {
          setError({ code: prep.code });
          return;
        }
        if (prep.ask) {
          setBlanks(prep.ask);
          return;
        }
        fillNote = prep.note;
      } catch (e) {
        setError({ code: failureCode(e, 'assign_offline') });
        return;
      } finally {
        busy.current = false;
        setPending(false);
      }
      setBlanks(null);
      busy.current = true;
      setPending(true);
    }
    // A share has no day: one id per client, kept while the dialog is open, so a retry shares once.
    const sent = chosen.map((c) => {
      if (share) return { clientId: c.id, id: idFor(c.id, 'any-time') };
      const day = dayFor(c.id);
      return { clientId: c.id, date: day, id: idFor(c.id, day) };
    });
    try {
      const outcome = await assignToClients({ kind: share ? 'any_time' : source.kind, sourceId: source.id, today, targets: sent });
      if (!outcome.ok) {
        setError({ code: outcome.code });
        return;
      }
      setUncertain(false);
      const next = new Map(results);
      for (const r of outcome.results) next.set(r.clientId, r);
      // Earlier successes count too, so the summary covers the whole dialog.
      const all = [...next.values()];
      if (outcome.results.every((r) => r.ok)) {
        await dialogRef.current?.close();
        onDone(`${share ? shareWithSummary(source.name, all) : assignSummary(source.name, all, verb === 'Copied' ? 'Copied' : 'Assigned')}${fillNote ? ` ${fillNote}.` : ''}`);
        return;
      }
      setResults(next);
      // The summary names the program or workout, so it stays hidden in recordings.
      setError({ code: 'assign_partial_failed', text: share ? shareWithSummary(source.name, all) : assignSummary(source.name, all, verb === 'Copied' ? 'Copied' : 'Assigned'), safe: false });
    } catch (e) {
      // After a deploy nothing reached the server: reload once (the dialog and its picks come back).
      if (isStaleDeployError(e) && reloadAfterDeploy()) return;
      // The same clients and days keep their ids, so trying again can't copy twice.
      setError({ code: failureCode(e, isCopy ? 'copy_offline' : 'assign_offline') });
      if (!isStaleDeployError(e)) setUncertain(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const n = chosen.length;
  // Picked clients or a day but not sent yet: closing asks "Discard changes?" first.
  const startSelected = new Set(preselect);
  const dirty =
    results.size === 0 &&
    (selected.size !== startSelected.size || [...selected].some((id) => !startSelected.has(id)) || date !== initialDate || freeDay || noDay);
  // The picks survive a reload, a deploy's automatic one included (lib/page-draft.ts): the dialog doesn't reopen by
  // itself (a leftover ?sheet= must not open it, adaptive-dialog.spec.ts), but opening it again brings them back. Not once a try may have gone
  // through (uncertain, or some clients done): the ids are new after a reload, so assigning again could copy twice.
  type Picks = { selected: string[]; date: string; freeDay: boolean; noDay?: boolean };
  const picks = useMemo(() => ({ selected: [...selected], date, freeDay, noDay }), [selected, date, freeDay, noDay]);
  const draft = usePageDraft<Picks>({
    scope: `assign:${source.kind}:${source.id}`,
    base: 'assign',
    value: picks,
    dirty: dirty && !uncertain,
    parse: (raw) => {
      const v = raw as Partial<Picks> | null;
      return v && Array.isArray(v.selected) && v.selected.every((x) => typeof x === 'string') && typeof v.date === 'string' && typeof v.freeDay === 'boolean'
        ? { selected: v.selected, date: v.date, freeDay: v.freeDay, noDay: v.noDay === true }
        : null;
    },
    onRestore: (v) => {
      setSelected(new Set(v.selected));
      setDate(v.date);
      setFreeDay(v.freeDay);
      setNoDay(v.noDay === true);
    },
  });
  const assignBlocked = n === 0 ? 'Pick at least 1 client' : dateError ?? (missingProgram ? 'This program no longer exists' : null);
  const action = isCopy ? 'Copy' : share ? 'Share' : 'Assign';
  const label = pending
    ? `${isCopy ? 'Copying' : share ? 'Sharing' : 'Assigning'}…`
    : clashing.length > 0
      ? 'Add alongside'
      : n > 1
        ? share
          ? `Share with ${n} clients`
          : `${action} to ${n} clients`
        : action;

  const footer = (
    <>
      {error?.code === 'stale_deploy' ? <ReloadButton className={calendar.smallButton} /> : null}
      <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()} disabled={pending} data-ph-capture-attribute-label="assign_cancel" data-ph-safe="">
        {results.size > 0 ? 'Close' : 'Cancel'}
      </Button>
      {clashing.length > 0 && !useFreeDay ? (
        <Button variant="secondary" onClick={() => dayPicker.current?.openField()} disabled={pending}>
          Pick another date
        </Button>
      ) : null}
      {clients.length > 0 && !blanks ? (
        <Button
          onClick={() => void assign()}
          pending={pending}
          disabled={assignBlocked !== null}
          disabledReason={assignBlocked ?? undefined}
          data-ph-capture-attribute-label="assign_save"
        >
          {label}
        </Button>
      ) : null}
    </>
  );

  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`assign-${source.kind}-${source.id}`}
      title={isCopy ? `Copy ${source.name} to…` : `Assign ${source.name}`}
      onClose={onClose}
      dirty={dirty}
      discardText={isCopy ? "You haven't copied it yet." : "You picked clients but haven't assigned yet."}
      busy={pending}
      noKeyboardOnTouch
      fullScreenOnPhone
      footer={footer}
    >
      {isCopy ? (
        <p className={calendar.dialogBody}>
          Copies it as it is now, with your changes, as a separate workout: later program or library edits won&apos;t
          change the copy.
        </p>
      ) : null}
      {blanks ? (
        <BlankExercisesPanel
          blanks={blanks}
          addValuesLabel={source.kind === 'program' ? 'Add values in the program' : 'Add values in the workout'}
          onAddValues={() => {
            const href = source.kind === 'program' ? `/programs/${source.id}` : `/workouts/${source.id}`;
            void dialogRef.current?.close().then(() => router.push(href));
          }}
          onClientPicks={() => void assign(blanks.map((b) => b.id))}
        />
      ) : loadError ? (
        <ErrorText code={loadError} />
      ) : targets === null ? (
        <p className={calendar.caption} role="status">Loading clients…</p>
      ) : clients.length === 0 ? (
        <p className={calendar.dialogBody}>You have no clients yet. Invite one from Clients first.</p>
      ) : (
        <>
          <SearchBox
            label="Search clients"
            value={query}
            onChange={setQuery}
            aria-controls={listId}
            // Ready to type when the list arrives; on a phone the keyboard waits for a tap.
            autoFocus={!touch}
          />
          <div className={styles.listHead}>
            <span className={calendar.caption}>{n === 0 ? 'No clients picked' : `${n} picked`}</span>
            {shown.some((c) => !selected.has(c.id) && !assigned(c.id) && !hasIt(c.id)) ? (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => setSelected((s) => new Set([...s, ...shown.filter((c) => !assigned(c.id) && !hasIt(c.id)).map((c) => c.id)]))}
              >
                Select all{debounced.trim() ? ' shown' : ''}
              </button>
            ) : n > 0 ? (
              <button type="button" className={styles.linkButton} onClick={() => setSelected(new Set())}>
                Clear
              </button>
            ) : null}
          </div>
          <ul id={listId} className={styles.clients} aria-label="Clients">
            {shown.length === 0 ? (
              <li>
                <SearchEmpty things="clients" query={debounced} onClear={() => setQuery('')} className={calendar.caption} />
              </li>
            ) : null}
            {shown.map((c) => {
              const result = results.get(c.id);
              const has = hasIt(c.id);
              const on = selected.has(c.id) && !assigned(c.id) && !has;
              const clashes = on ? clashesFor(c.id) : [];
              return (
                <li key={c.id} className={cx(styles.client, has && styles.hasIt)}>
                  <label className={styles.clientLabel}>
                    <input type="checkbox" checked={on || assigned(c.id)} disabled={assigned(c.id) || has || pending} onChange={() => toggle(c.id)} data-ph-capture-attribute-label="assign_pick_client" />
                    <span aria-hidden="true" className={styles.avatar}>
                      {initials(nameOf(c))}
                    </span>
                    <span className={styles.clientName}>{nameOf(c)}</span>
                  </label>
                  {result?.ok ? (
                    <span className={styles.done}>{verb} ✓</span>
                  ) : has ? (
                    <span className={styles.note}>Already has it</span>
                  ) : result && !result.ok && on ? (
                    <span className={styles.failed}>{errorMessage(result.code)}</span>
                  ) : on && useFreeDay ? (
                    <span className={styles.note}>{formatShortDay(dayFor(c.id))}</span>
                  ) : clashes.length > 0 ? (
                    <span className={styles.note}>{isWorkout ? 'Has a workout that day' : 'Has workouts on some days'}</span>
                  ) : (
                    <Chip tone={CHIP_TONE[planned(c.id).kind]} className={styles.statusChip}>
                      {planned(c.id).label}
                    </Chip>
                  )}
                </li>
              );
            })}
          </ul>

          {isWorkout ? (
            <fieldset className={styles.modes}>
              <legend>Which day</legend>
              <label className={styles.mode}>
                <input type="radio" name={`${titleId}-mode`} checked={!freeDay && !noDay} onChange={() => { setFreeDay(false); setNoDay(false); }} />
                <span>The same day for everyone</span>
              </label>
              <label className={styles.mode}>
                <input type="radio" name={`${titleId}-mode`} checked={freeDay && !noDay} onChange={() => { setFreeDay(true); setNoDay(false); }} />
                <span>Each client&apos;s next free day</span>
              </label>
              {source.kind === 'workout' ? (
                <label className={cx(styles.mode, styles.modeApart)}>
                  <input type="radio" name={`${titleId}-mode`} checked={noDay} onChange={() => setNoDay(true)} data-ph-capture-attribute-label="assign_no_day" />
                  <span>
                    <b className={noDay ? styles.modeOn : undefined}>No day</b>
                    <span className={styles.modeHint}>They start it any time. Never counts as missed.</span>
                  </span>
                </label>
              ) : null}
            </fieldset>
          ) : null}
          {useFreeDay || share ? null : (
            <QuickDayPicker
              ref={dayPicker}
              legend={isWorkout ? 'Day' : 'Start'}
              today={today}
              value={date}
              onChange={(d) => {
                setDate(d);
                setError(null);
              }}
              inputId={dateInputId}
              captureLabel="assign_pick_date"
              fieldLabel={isWorkout ? 'Date' : 'Start date'}
              fieldMin={isWorkout ? today : earliestProgramStart(today)}
              error={dateError}
            />
          )}
          {!isWorkout && !dateError && date < today ? (
            <p className={calendar.pastNote}>
              <span aria-hidden="true" className={calendar.pastMarker}>●</span>
              <span>This start date is in the past. Workouts before today will show as missed later.</span>
            </p>
          ) : null}
          {missingProgram ? <ErrorText code="program_missing" /> : null}
          {clashing.length > 0 ? (
            <section className={calendar.clashNote} aria-labelledby={clashTitleId} role="status">
              <p id={clashTitleId} className={calendar.clashTitle}>
                <span aria-hidden="true" className={calendar.pastMarker}>●</span>{' '}
                {clashing.length === 1 ? '1 client already has' : `${clashing.length} clients already have`} a workout on{' '}
                {isWorkout ? 'that day' : 'some of these days'}
              </p>
              <ul className={calendar.clashList}>
                {clashing.map(({ client, clashes }) => (
                  <li key={client.id}>
                    {nameOf(client)}: {clashes.map((x) => `${formatShortDay(x.date)} (${x.names.join(', ')})`).join('; ')}
                  </li>
                ))}
              </ul>
              <p className={calendar.dialogBody}>
                Pick another date, or add alongside these. Nothing already there is replaced.
              </p>
            </section>
          ) : null}
        </>
      )}
      <RestoredNote draft={draft} inline />
      {error ? <ErrorText code={error.code} safe={error.safe}>
          {error.text}
        </ErrorText> : null}
      {uncertain ? (
        <p className={calendar.pastNote}>
          <span aria-hidden="true" className={calendar.pastMarker}>●</span>
          <span>{MAYBE_SENT}</span>
        </p>
      ) : null}
    </AdaptiveDialog>
  );
}
