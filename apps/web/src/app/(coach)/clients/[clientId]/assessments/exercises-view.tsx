'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DRAFT_RULE_NOTE,
  SLOT_LABELS,
  addChoices,
  addPick,
  buildSuggestedWorkout,
  defaultPicks,
  doseText,
  isDraftCorrective,
  isDraftRule,
  livePicks,
  regionSideLabel,
  removePick,
  reopenedPicks,
  suggestedWorkoutLine,
  suggestedWorkoutName,
  swapPick,
  workoutSections,
  type ClientFlag,
  type CorrectiveChoice,
  type CorrectivePick,
  type ErrorCode,
  type ExercisePrefs,
  type OptionGroup,
  type StoredMark,
  type UnitsLike,
  type WorkoutDoc,
} from '@caltracker/shared';
import { MarkChip } from '@/components/assessment-findings/labels';
import { ReloadButton } from '@/components/reload-button';
import { Button, ErrorText, PhoneActionBar } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import { useLocalToday } from '@/lib/local-today';
import calendar from '@/components/calendar/calendar.module.css';
import { WorkoutSheet } from '../../../programs/[id]/workout-sheet';
import { shareNewWorkoutWithoutADay } from '../actions';
import { finishAssessment, saveAssessmentPicks } from './actions';
import type { RunPaths } from './links';
import type { AssessmentDetail } from './load';
import { SECTION_NAMES, assessmentOptionGroups } from './suggested-groups';
import { OptionCaution } from './suggested-parts';
import { ShareWithoutADayDialog } from './share-dialog';
import { AddSheet, SwapSheet } from './suggested-sheets';
import base from './assessments.module.css';
import page from './findings.module.css';
import styles from './suggested.module.css';

const AUTOSAVE_MS = 500;
type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; code: ErrorCode };
type OpenSheet = { kind: 'swap'; current: CorrectivePick } | { kind: 'add'; status: 'over' | 'under' };

/**
 * Suggested workout (Final A), the step after Findings, for a client and for a person not in the app yet: already made
 * from the default picks (the coach's own exercises, or the top built-in; never a cautioned one), "Release and stretch"
 * then "Strengthen". Swap, "+ Add exercise" and "Remove from workout" change only the saved picks (autosaved). Untouched
 * default picks are saved only by the main button, so a flag opened later still changes them.
 *
 * A person: "Finish" finishes the assessment and keeps the picks with it. A client: "Choose a day for John" finishes it
 * (if still a draft) and opens the picks in the normal workout builder (AS5b), where "Assign to client" picks the day.
 * "Share without a day" (drawn 24 Dec 2026) asks once, finishes it the same way and puts the picks, as they are, in the
 * client's Any time list. "Finish without a workout" finishes it with no picks.
 */
export function ExercisesView({
  client,
  paths,
  assessment,
  marks,
  savedPicks,
  coach,
  builtins,
  labels,
  current,
  units,
  workspaceId,
  prefs,
  flags = [],
}: {
  /** For a person not in the app yet, `id` is the assessment's (they have none). */
  client: { id: string; name: string; firstName: string };
  paths: RunPaths;
  assessment: AssessmentDetail;
  marks: StoredMark[];
  savedPicks: CorrectivePick[] | null;
  coach: CorrectiveChoice[];
  builtins: CorrectiveChoice[];
  labels: Record<string, string>;
  current: boolean;
  units: UnitsLike;
  workspaceId: string;
  prefs: Record<string, ExercisePrefs>;
  /** Their open flags: cautioned exercises are marked and not picked by default. */
  flags?: readonly ClientFlag[];
}) {
  const router = useRouter();
  const today = useLocalToday();
  const [done, setDone] = useState(assessment.status === 'done');
  const report = `${paths.base}/${assessment.id}`;
  const groups: OptionGroup[] = useMemo(() => assessmentOptionGroups(assessment, marks, { coach, builtins }, labels, flags), [assessment, marks, coach, builtins, labels, flags]);
  const draftRules = groups.some((g) => g.sources.some(isDraftRule) || g.options.some((o) => !o.yours && o.builtinKey !== null && isDraftCorrective(o.builtinKey)));
  const [picks, setPicksState] = useState<CorrectivePick[]>(() => {
    if (savedPicks === null) return livePicks(groups, defaultPicks(groups));
    return assessment.status === 'done' ? livePicks(groups, savedPicks) : reopenedPicks(groups, savedPicks);
  });
  const latest = useRef(picks);
  /** A change by the coach that is not saved yet. */
  const dirty = useRef(false);
  /** This workout is stored. Untouched default picks are not: they are worked out again each time, from today's flags. */
  const stored = useRef(savedPicks !== null);
  const [save, setSave] = useState<SaveState>({ kind: savedPicks === null ? 'idle' : 'saved' });
  const [choosing, setChoosing] = useState<OpenSheet | null>(null);
  const [busy, setBusy] = useState<'main' | 'share' | 'without' | null>(null);
  const [sharing, setSharing] = useState(false);
  /** The shared workout's id, made once: Share again after a lost answer saves the same one, never a second. */
  const shareId = useRef<string | null>(null);
  const [sheet, setSheet] = useState<WorkoutDoc | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));

  const persist = useCallback((): Promise<boolean> => {
    chain.current = chain.current.then(async () => {
      if (!dirty.current || !current) return true;
      dirty.current = false;
      setSave({ kind: 'saving' });
      try {
        const outcome = await saveAssessmentPicks(assessment.id, latest.current);
        if (!outcome.ok) {
          // Still to save: the next change, or Finish, tries again.
          dirty.current = true;
          setSave({ kind: 'error', code: outcome.code });
          return false;
        }
        stored.current = true;
        setSave({ kind: 'saved' });
        return true;
      } catch (e) {
        dirty.current = true;
        setSave({ kind: 'error', code: failureCode(e, 'assessment_save_failed') });
        return false;
      }
    });
    return chain.current;
  }, [assessment.id, current]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    return persist();
  }, [persist]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function change(next: CorrectivePick[]) {
    if (!current) return;
    latest.current = next;
    setPicksState(next);
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), AUTOSAVE_MS);
  }

  /** Finishes a draft (score stored, results and findings locked). True when it is done. */
  async function finishIfDraft(): Promise<boolean> {
    if (done) return true;
    const outcome = await finishAssessment(assessment.id);
    if (!outcome.ok) {
      setSave({ kind: 'error', code: outcome.code });
      return false;
    }
    setDone(true);
    return true;
  }

  const ordered = livePicks(groups, picks);
  const sections = workoutSections(groups, ordered);
  const count = sections.reduce((n, s) => n + s.rows.length, 0);

  /** Keeps what is on screen (untouched default picks too, or a draft whose saved ones lost one to a new flag) and finishes a draft. */
  async function keepAndFinish(): Promise<boolean> {
    if (!done || !stored.current) dirty.current = true;
    return (await flush()) && (await finishIfDraft());
  }

  /** The picks as a workout for this client. */
  const suggested = () => buildSuggestedWorkout({ name: suggestedWorkoutName(client.firstName), groups, picks: ordered, makeId: () => crypto.randomUUID() });

  /** The main button: a person's assessment is finished with its picks; a client's workout opens in the builder. */
  async function next() {
    if (busy || count === 0 || !current) return;
    setBusy('main');
    try {
      if (!(await keepAndFinish())) return;
      if (paths.person) {
        // A full load: the same address now shows the report, straight from the server.
        window.location.replace(report);
        return;
      }
      const doc = suggested();
      if (doc) setSheet(doc);
    } catch (e) {
      setSave({ kind: 'error', code: failureCode(e, 'assessment_finish_failed') });
    } finally {
      setBusy(null);
    }
  }

  /** "Share" in the question: the workout goes to the client's Any time list, then their Training page opens. */
  async function share() {
    if (busy || count === 0 || !current) return;
    setBusy('share');
    let shared = false;
    try {
      if (!(await keepAndFinish())) return;
      const doc = suggested();
      if (!doc) return;
      shareId.current ??= doc.id;
      const outcome = await shareNewWorkoutWithoutADay({ clientId: client.id, doc: { ...doc, id: shareId.current } });
      if (!outcome.ok) {
        // This id can't be used again (the earlier try landed and was taken back since): the next Share is a new one.
        if (outcome.code === 'any_time_taken_back' || outcome.code === 'schedule_conflict') shareId.current = null;
        setSave({ kind: 'error', code: outcome.code });
        return;
      }
      shared = true;
      router.push(`/clients/${client.id}/training`);
    } catch (e) {
      setSave({ kind: 'error', code: failureCode(e, 'any_time_save_failed') });
    } finally {
      // Shared: the buttons stay off until the Training page is there.
      if (!shared) setBusy(null);
    }
  }

  async function finishWithout() {
    if (busy) return;
    setBusy('without');
    const kept = latest.current;
    const unsaved = dirty.current;
    let finished = false;
    try {
      // No workout: no picks stay with the assessment, so its report lists none.
      latest.current = [];
      dirty.current = true;
      if (!(await flush())) return;
      if (!(await finishIfDraft())) return;
      finished = true;
      window.location.replace(report);
    } catch (e) {
      setSave({ kind: 'error', code: failureCode(e, 'assessment_finish_failed') });
    } finally {
      if (!finished) {
        // Not finished: the workout on screen is still the one to save, if the empty one was stored in its place.
        latest.current = kept;
        dirty.current = unsaved || stored.current;
      }
      setBusy(null);
    }
  }

  async function back() {
    await flush();
    router.push(`${report}/findings`);
  }
  async function close() {
    await flush();
    router.push(done ? report : paths.home);
  }

  const status = save.kind === 'saving' ? 'Saving…' : save.kind === 'saved' ? 'Saved' : null;
  const empty = groups.length === 0;
  const without = !done && current;
  const canShare = !paths.person && !empty;
  const withoutLink = without ? (
    <button type="button" className={styles.textButton} aria-disabled={busy !== null || undefined} onClick={() => void finishWithout()} data-testid="finish-without-workout" data-ph-safe="">
      Finish without a workout
    </button>
  ) : null;

  const mainButton = (
    <Button
      className={styles.main}
      onClick={() => void next()}
      pending={busy === 'main'}
      disabled={count === 0 || !current}
      aria-describedby={count === 0 ? 'make-why' : undefined}
      phSafe={paths.person}
      data-testid="suggested-main"
    >
      {canShare ? <svg className={styles.pairIcon} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M9 3v4M15 3v4" /></svg> : null}
      {paths.person ? (
        'Finish'
      ) : (
        <span>
          Choose a day<span className={cx(canShare && styles.nameInPair)}> for {client.firstName}</span>
        </span>
      )}
    </Button>
  );

  return (
    <div className={page.page} data-testid="assessment-exercises">
      <header className={base.runHead}>
        <div>
          <p className={base.caption}>
            <span>{client.name}</span> · {SLOT_LABELS[assessment.slot]}
          </p>
          <h1 className={base.runTitle}>Suggested workout</h1>
        </div>
        <button type="button" className={base.close} aria-label="Close" onClick={() => void close()}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      {!current ? <p className={page.lockedNote}>{client.name} is no longer your client, so these picks can’t change.</p> : null}

      {empty ? (
        <div className={page.empty}>
          {done ? (
            <p className={base.caption}>No muscle was confirmed in Findings, so there is no workout.</p>
          ) : (
            <>
              <strong>No confirmed muscles yet</strong>
              <p className={base.caption}>Go back to Findings and confirm (✓) the muscles you agree with. Each one gets a few exercises here.</p>
              <Button variant="secondary" className={styles.start} onClick={() => void back()} phSafe>Back to Findings</Button>
            </>
          )}
        </div>
      ) : (
        <>
          <p className={styles.line}>{suggestedWorkoutLine(groups, count, client.firstName)}</p>
          {draftRules ? <p className={base.caption} data-testid="draft-rules">{DRAFT_RULE_NOTE}</p> : null}
          <div className={styles.columns}>
            {sections.map((s) => {
              const canAdd = current && addChoices(groups, ordered, s.status).length > 0;
              return (
                <section key={s.status} className={styles.section} aria-labelledby={`workout-${s.status}`} data-testid={`workout-${s.status}`}>
                  <div className={styles.sectionHead}>
                    <h2 id={`workout-${s.status}`} data-ph-safe="">{SECTION_NAMES[s.status]}</h2>
                    <MarkChip status={s.status} />
                    <span className={styles.count} aria-label={`${s.rows.length} ${s.rows.length === 1 ? 'exercise' : 'exercises'}`}>{s.rows.length}</span>
                  </div>
                  {s.rows.length > 0 ? (
                    <ul className={styles.rows}>
                      {s.rows.map(({ muscleId, option: o }, i) => (
                        // By place, not by exercise: after a swap the focus goes back to the same row's button.
                        <li key={i} data-testid="workout-row">
                          <div className={styles.row}>
                            <span className={styles.thumb} aria-hidden="true">
                              {o.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element -- plain img keeps the app host-agnostic (no image optimizer)
                                <img src={o.imageUrl} alt="" width={40} height={40} loading="lazy" decoding="async" />
                              ) : (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" /></svg>
                              )}
                            </span>
                            <span className={styles.text}>
                              <span className={styles.name} data-ph-safe="">{o.name}</span>
                              <span className={`${styles.meta} ${styles.rowMeta}`}>
                                <span>{doseText(o.dose)}</span>
                                <span className={styles.dot}> · </span>
                                <span data-ph-safe="">{regionSideLabel(muscleId, 'none')}</span>
                              </span>
                            </span>
                            {current ? (
                              <button
                                type="button"
                                className={styles.swap}
                                aria-label={`Swap ${o.name}`}
                                aria-haspopup="dialog"
                                onClick={() => setChoosing({ kind: 'swap', current: { muscleId, status: s.status, exerciseId: o.exerciseId } })}
                                data-testid="swap-exercise"
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h14l-3-3M20 16H6l3 3" /></svg>
                                Swap
                              </button>
                            ) : null}
                          </div>
                          <OptionCaution option={o} firstName={client.firstName} className={styles.rowCaution} />
                        </li>
                      ))}
                    </ul>
                  ) : !canAdd && current ? (
                    <p className={styles.none}>No exercise suggested for this muscle yet.</p>
                  ) : null}
                  {canAdd ? (
                    <button type="button" className={styles.add} aria-haspopup="dialog" onClick={() => setChoosing({ kind: 'add', status: s.status })} data-testid={`add-exercise-${s.status}`} data-ph-safe="">
                      + Add exercise
                    </button>
                  ) : null}
                </section>
              );
            })}
          </div>
          {count === 0 ? <p id="make-why" className={base.caption}>Pick at least one exercise to make the workout.</p> : null}
        </>
      )}

      {save.kind === 'error' ? (
        <div className={base.saveError}>
          <ErrorText code={save.code} />
          {save.code === 'stale_deploy' ? <ReloadButton className={calendar.smallButton} /> : null}
        </div>
      ) : null}
      {!empty || without ? (
        <PhoneActionBar className={cx(styles.bar, canShare && without && styles.barTwoLines)} status={status && !empty ? <span className={base.statusOk}>{status}</span> : undefined} label="Suggested workout actions">
          {canShare ? null : withoutLink}
          {!empty ? (
            <>
              <Button variant="secondary" className={page.backButton} onClick={() => void back()} phSafe>Back</Button>
              {canShare ? (
                <div className={styles.pair}>
                  {mainButton}
                  {/* Not phSafe: its spoken label on a phone has the client's name. */}
                  <Button
                    variant="secondary"
                    className={styles.share}
                    onClick={() => {
                      if (!busy) setSharing(true);
                    }}
                    pending={busy === 'share'}
                    disabled={count === 0 || !current}
                    aria-haspopup="dialog"
                    aria-describedby={count === 0 ? 'make-why' : undefined}
                    data-testid="share-without-a-day"
                  >
                    <span>
                      Share <span className={styles.spokenOnPhone}>with {client.firstName} </span>without a day
                    </span>
                  </Button>
                </div>
              ) : (
                mainButton
              )}
            </>
          ) : null}
          {canShare ? withoutLink : null}
        </PhoneActionBar>
      ) : null}

      {choosing?.kind === 'swap' ? (
        <SwapSheet
          groups={groups}
          picks={ordered}
          current={choosing.current}
          firstName={client.firstName}
          onSwap={(exerciseId) => change(swapPick(ordered, choosing.current, exerciseId))}
          onRemove={() => change(removePick(ordered, choosing.current.exerciseId))}
          onClose={() => setChoosing(null)}
        />
      ) : null}
      {choosing?.kind === 'add' ? (
        <AddSheet groups={groups} picks={ordered} status={choosing.status} firstName={client.firstName} onAdd={(pick) => change(addPick(ordered, pick))} onClose={() => setChoosing(null)} />
      ) : null}
      {sharing ? (
        <ShareWithoutADayDialog
          assessmentId={assessment.id}
          firstName={client.firstName}
          exercises={sections.flatMap((s) => s.rows.map((r) => r.option.name))}
          onShare={() => void share()}
          onClose={() => setSharing(false)}
        />
      ) : null}
      {sheet ? (
        <WorkoutSheet
          target={{ kind: 'suggested', clientId: client.id, clientName: client.name, today, doc: sheet }}
          units={units}
          workspaceId={workspaceId}
          exercisePrefs={prefs}
          onSaved={(saved) => {
            setSheet(null);
            if (saved.kind !== 'client') return;
            router.push(`/clients/${client.id}/training?from=${saved.date}`);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  );
}
