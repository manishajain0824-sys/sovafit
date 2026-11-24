'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SLOT_LABELS,
  followUpShown,
  type CheckpointDef,
  type CheckpointResult,
  type ErrorCode,
  type MeasureDef,
  type Severity,
  type Side,
  type TestDefinition,
  type TestEntry,
  type TestStatus,
} from '@caltracker/shared';
import { ReloadButton } from '@/components/reload-button';
import { AdaptiveDialog, Button, ErrorText, PhoneActionBar, TextAreaField, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode, isStaleDeployError } from '@/lib/action-errors';
import { useBackLayer } from '@/lib/open-layer';
import { reloadAfterDeploy } from '@/lib/page-draft';
import { useMediaQuery } from '@/lib/use-media-query';
import { RestoredNote, usePageDraft } from '@/lib/use-page-draft';
import calendar from '@/components/calendar/calendar.module.css';
import { saveAssessmentTest } from './actions';
import type { RunPaths } from './links';
import type { AssessmentDetail } from './load';
import { EyeIcon, NewPersonChip } from './parts';
import styles from './assessments.module.css';

const SIDE_WORD: Record<Side, string> = { L: 'left', R: 'right', none: '' };
const UNIT: Record<MeasureDef['unit'], string> = { cm: 'cm', deg: '°', s: 's' };
const AUTOSAVE_MS = 700;

/** Server renders this tab has already shown. Seeing one again means a cached copy (Back, the iPhone back swipe). */
const shownRenders = new Set<string>();

type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; code: ErrorCode };

/** Where to open: ?test=N when given, else the first test not yet looked at (resume), else the last. */
export function startIndex(tests: AssessmentDetail['tests'], fromUrl: number | null): number {
  if (fromUrl !== null && Number.isInteger(fromUrl) && fromUrl >= 1 && fromUrl <= tests.length) return fromUrl - 1;
  const pending = tests.findIndex((t) => t.entry.status === 'pending');
  return pending === -1 ? Math.max(0, tests.length - 1) : pending;
}

const severityOf = (results: readonly CheckpointResult[], id: string, side: Side): Severity =>
  results.find((r) => r.checkpointId === id && r.side === side)?.severity ?? 'normal';

/**
 * Running an assessment (AS3): one test per screen. The how-to steps and the "what to watch" line sit behind a ? next
 * to the test name (Luca's feedback: a popover on iPad and desktop, a sheet on iPhone), so the checkpoints by body
 * region get the whole width: two columns on iPad and desktop (Front / Side switch and one column on a phone), Normal / Slight / Severe per
 * side with Normal pre-selected (tap Slight or Severe again to go back to Normal), measurements, the heel-lift
 * follow-up, "Type done", discomfort L / R, Stop test, a note. Every change is saved as a draft a moment later, so
 * the coach can close it and pick it up again where they left off.
 *
 * Never on old data: a cached copy of the page (browser Back from Findings, the back swipe, the back-forward cache)
 * reloads itself from the server at the address's test, and every save sends the test's revision, so a screen that
 * is somehow still stale gets "Reload — this assessment changed" instead of writing over newer marks.
 */
export function RunView({
  client,
  paths,
  assessment,
  testFromUrl,
  renderId,
}: {
  client: { id: string; name: string };
  paths: RunPaths;
  assessment: AssessmentDetail;
  testFromUrl: number | null;
  /** Unique per server render (see shownRenders). */
  renderId: string;
}) {
  const router = useRouter();
  const tests = assessment.tests;
  // Decided on mount, so a cached copy never paints its old marks (the server render is always fresh).
  const [stale, setStale] = useState(() => typeof window !== 'undefined' && shownRenders.has(renderId));
  useEffect(() => {
    if (stale) window.location.reload();
    else shownRenders.add(renderId);
  }, [stale, renderId]);
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setStale(true);
      window.location.reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  // The revision each test was loaded or last saved at.
  const revisions = useRef<Record<string, number>>(Object.fromEntries(tests.map((t) => [t.id, t.revision])));
  // The same, for the draft (read while rendering).
  const [savedRevisions, setSavedRevisions] = useState<Record<string, number>>(() => Object.fromEntries(tests.map((t) => [t.id, t.revision])));
  // Each test's entry as last loaded or saved, as JSON: a test whose entry differs has marks not saved yet.
  const [savedJson, setSavedJson] = useState<Record<string, string>>(() => Object.fromEntries(tests.map((t) => [t.id, JSON.stringify(t.entry)])));
  const [index, setIndex] = useState(() => startIndex(tests, testFromUrl));
  const [entries, setEntriesState] = useState<Record<string, TestEntry>>(() => Object.fromEntries(tests.map((t) => [t.id, t.entry])));
  // The newest entries for saves that run after a render (autosave timer, the save queue).
  const entriesRef = useRef(entries);
  const setEntries = useCallback((update: (all: Record<string, TestEntry>) => Record<string, TestEntry>) => {
    const next = update(entriesRef.current);
    entriesRef.current = next;
    setEntriesState(next);
  }, []);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [moving, setMoving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyTest = useRef<string | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));

  const test = tests[index];

  const persist = useCallback((testId: string, status?: TestStatus): Promise<boolean> => {
    chain.current = chain.current.then(async () => {
      const entry = entriesRef.current[testId];
      if (!entry) return false;
      const toSave = status ? { ...entry, status } : entry;
      setSave({ kind: 'saving' });
      try {
        const outcome = await saveAssessmentTest(testId, toSave, revisions.current[testId] ?? 0);
        if (!outcome.ok) {
          setSave({ kind: 'error', code: outcome.code });
          return false;
        }
        revisions.current[testId] = outcome.revision;
        setSavedRevisions((all) => ({ ...all, [testId]: outcome.revision }));
        setSavedJson((all) => ({ ...all, [testId]: JSON.stringify(toSave) }));
        if (status) setEntries((all) => ({ ...all, [testId]: { ...(all[testId] ?? toSave), status } }));
        setSave({ kind: 'saved' });
        return true;
      } catch (e) {
        // After a deploy: reload once to pick up the new version; the draft brings the marks back.
        if (isStaleDeployError(e) && reloadAfterDeploy()) return false;
        setSave({ kind: 'error', code: failureCode(e, 'assessment_save_failed') });
        return false;
      }
    });
    return chain.current;
  }, [setEntries]);

  /** Saves the change a moment later (autosave), and any change still waiting right away when asked. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const id = dirtyTest.current;
    dirtyTest.current = null;
    return id ? persist(id) : chain.current;
  }, [persist]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function change(testId: string, update: (e: TestEntry) => TestEntry) {
    setEntries((all) => {
      const current = all[testId];
      return current ? { ...all, [testId]: update(current) } : all;
    });
    if (dirtyTest.current && dirtyTest.current !== testId) void flush();
    dirtyTest.current = testId;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }

  function go(next: number) {
    setIndex(next);
    const url = new URL(window.location.href);
    url.searchParams.set('test', String(next + 1));
    window.history.replaceState(window.history.state, '', url);
    window.scrollTo({ top: 0 });
  }

  async function leave(status: TestStatus) {
    if (!test || moving) return;
    setMoving(true);
    try {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      dirtyTest.current = null;
      const ok = await persist(test.id, status);
      if (!ok) return;
      if (index < tests.length - 1) {
        go(index + 1);
        return;
      }
      // After the last test: the Limitations & injuries step (body map, AS4), then the findings review. The assessment
      // stays a draft until the coach finishes it there.
      router.push(`${paths.base}/${assessment.id}/limitations`);
      return;
    } catch (e) {
      setSave({ kind: 'error', code: failureCode(e, 'assessment_save_failed') });
    } finally {
      setMoving(false);
    }
  }

  // Marks not saved yet survive a reload, a deploy's automatic one included (lib/page-draft.ts). Only the tests with
  // unsaved marks are kept, each with the revision it was last saved at; after the reload one is put back (and saved)
  // only where the server is still at that revision, so a mark saved since, here or in another tab, is never undone.
  const [restoredGen, setRestoredGen] = useState(0);
  type Kept = Record<string, { entry: TestEntry; revision: number }>;
  const unsaved = useMemo(() => {
    const out: Kept = {};
    for (const [id, entry] of Object.entries(entries)) {
      if (JSON.stringify(entry) !== savedJson[id]) out[id] = { entry, revision: savedRevisions[id] ?? 0 };
    }
    return out;
  }, [entries, savedJson, savedRevisions]);
  const draft = usePageDraft<Kept>({
    scope: `assessment-run:${assessment.id}`,
    base: assessment.id,
    value: unsaved,
    dirty: Object.keys(unsaved).length > 0,
    parse: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const out: Kept = {};
      for (const t of tests) {
        const k = (raw as Record<string, { entry?: unknown; revision?: unknown } | undefined>)[t.id];
        if (!k || k.revision !== t.revision || !k.entry || typeof k.entry !== 'object') continue;
        out[t.id] = { entry: k.entry as TestEntry, revision: t.revision };
      }
      return Object.keys(out).length > 0 ? out : null;
    },
  });
  const keptMarks = draft.kept;
  useEffect(() => {
    if (!keptMarks) return;
    setEntries((all) => ({ ...all, ...Object.fromEntries(Object.entries(keptMarks).map(([id, k]) => [id, k.entry])) }));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, when the draft comes back from storage
    setRestoredGen((n) => n + 1);
    for (const id of Object.keys(keptMarks)) void persist(id);
  }, [keptMarks, setEntries, persist]);

  async function close() {
    await flush();
    router.push(paths.home);
  }

  if (!test || stale) return <div className={styles.run} aria-busy="true" data-testid={stale ? 'assessment-run-reloading' : undefined} />;
  const entry = entries[test.id] ?? test.entry;
  const def = test.definition;
  const last = index === tests.length - 1;
  const status = save.kind === 'saving' ? 'Saving…' : save.kind === 'saved' ? 'Draft saved' : null;

  return (
    <div className={styles.run} data-testid="assessment-run">
      <header className={styles.runHead}>
        <div>
          <p className={styles.caption}>
            <span>{client.name}</span> · {SLOT_LABELS[assessment.slot]} · test {index + 1} of {tests.length}
            {paths.person ? <NewPersonChip /> : null}
          </p>
          <div className={styles.runTitleRow}>
            <h1 className={styles.runTitle} data-ph-safe="">{def.name}</h1>
            <HowTo key={test.id} definition={def} />
          </div>
        </div>
        <button type="button" className={styles.close} aria-label="Close (your draft is kept)" onClick={() => void close()}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <ol className={styles.progress} aria-label={`Test ${index + 1} of ${tests.length}`}>
        {tests.map((t, i) => (
          <li key={t.id} data-state={i === index ? 'current' : (entries[t.id]?.status ?? 'pending') !== 'pending' ? 'done' : 'todo'} />
        ))}
      </ol>

      <TestScreen key={`${test.id}:${restoredGen}`} definition={def} entry={entry} onChange={(u) => change(test.id, u)} onStop={() => void leave('stopped')} busy={moving} />

      {save.kind === 'error' ? (
        <div className={styles.saveError}>
          <ErrorText code={save.code} />
          {save.code === 'stale_deploy' || save.code === 'assessment_changed' ? <ReloadButton className={calendar.smallButton} /> : null}
        </div>
      ) : null}
      <RestoredNote draft={draft} />
      <PhoneActionBar status={status ? <span className={styles.statusOk}>{status}</span> : undefined} label="Test actions" className={styles.runBar}>
        <Button variant="secondary" onClick={() => void leave('skipped')} disabled={moving} phSafe>Skip test</Button>
        <Button onClick={() => void leave('done')} pending={moving} phSafe>{last ? 'Next: Limitations & injuries' : 'Next test'}</Button>
      </PhoneActionBar>
    </div>
  );
}

function TestScreen({
  definition: def,
  entry,
  onChange,
  onStop,
  busy,
}: {
  definition: TestDefinition;
  entry: TestEntry;
  onChange: (u: (e: TestEntry) => TestEntry) => void;
  /** Stop test: ends this test and keeps what was entered. */
  onStop: () => void;
  busy: boolean;
}) {
  const [viewId, setViewId] = useState(def.views[0]?.id ?? 'front');

  const rate = (checkpointId: string, side: Side, severity: Severity) =>
    onChange((e) => {
      const results = e.results.filter((r) => !(r.checkpointId === checkpointId && r.side === side));
      if (severity !== 'normal') results.push({ checkpointId, side, severity });
      // A follow-up whose checkpoint went back to Normal is no longer asked: drop its answer.
      const followUps = Object.fromEntries(Object.entries(e.followUps).filter(([id]) => followUpShown(def, id, results)));
      return { ...e, results, followUps };
    });

  return (
    <div className={styles.runBody}>
      <div className={styles.runMain}>
        {def.views.length > 1 ? (
          <div className={`${styles.segments} ${styles.viewSwitch}`} data-fit="" role="radiogroup" aria-label="View">
            {def.views.map((v) => (
              <button key={v.id} type="button" role="radio" aria-checked={viewId === v.id} className={styles.segment} onClick={() => setViewId(v.id)} data-ph-safe="">
                {v.label}
              </button>
            ))}
          </div>
        ) : null}
        {def.typeDone ? (
          <TextField
            label={def.typeDone.label}
            value={entry.typeDone}
            placeholder={def.typeDone.placeholder}
            maxLength={120}
            onChange={(e) => {
              const typeDone = e.target.value;
              onChange((x) => ({ ...x, typeDone }));
            }}
          />
        ) : null}
        <div className={styles.views} data-count={def.views.length}>
          {def.views.map((v) => (
            <section key={v.id} className={styles.view} data-hidden={def.views.length > 1 && v.id !== viewId ? '' : undefined} aria-label={`${v.label} view`}>
              {v.groups.map((g) => (
                <div key={g.label} className={styles.group}>
                  <p className={`${styles.kicker} ${styles.groupLabel}`} data-ph-safe="">{g.label}</p>
                  {g.checkpoints.map((c) => (
                    <div key={c.id} className={styles.checkpoint}>
                      <CheckpointRow checkpoint={c} results={entry.results} onRate={rate} />
                      {def.followUps
                        .filter((f) => f.after === c.id && followUpShown(def, f.id, entry.results))
                        .map((f) => (
                          <div key={f.id} className={styles.followUp}>
                            <p className={styles.followTitle} data-ph-safe="">{f.label}</p>
                            <p className={styles.caption} data-ph-safe="">{f.prompt}</p>
                            <div className={styles.segments} data-fit="" role="group" aria-label={f.label}>
                              {f.options.map((o) => (
                                <button
                                  key={o.value}
                                  type="button"
                                  className={styles.segment}
                                  aria-pressed={entry.followUps[f.id] === o.value}
                                  data-ph-safe=""
                                  onClick={() =>
                                    onChange((e) => {
                                      const followUps = { ...e.followUps };
                                      if (followUps[f.id] === o.value) delete followUps[f.id];
                                      else followUps[f.id] = o.value;
                                      return { ...e, followUps };
                                    })
                                  }
                                >
                                  {o.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>

        {def.measures.map((m) => (
          <MeasureField key={m.id} measure={m} entry={entry} onChange={onChange} />
        ))}

        <div className={styles.safety}>
          <div className={styles.discomfort}>
            <p className={styles.followTitle} id="discomfort-label">Discomfort reported</p>
            <div className={styles.toggles} role="group" aria-labelledby="discomfort-label">
              {(['L', 'R'] as const).map((side) => {
                const on = side === 'L' ? entry.discomfortLeft : entry.discomfortRight;
                return (
                  <button
                    key={side}
                    type="button"
                    className={styles.toggle}
                    aria-pressed={on}
                    aria-label={`Discomfort ${SIDE_WORD[side]}`}
                    onClick={() => onChange((e) => (side === 'L' ? { ...e, discomfortLeft: !on } : { ...e, discomfortRight: !on }))}
                  >
                    {side}
                  </button>
                );
              })}
            </div>
          </div>
          <Button variant="secondary" size="compact" onClick={onStop} disabled={busy} phSafe>
            Stop test
          </Button>
        </div>

        <TextAreaField
          label="Note"
          value={entry.note}
          placeholder="Add a note"
          rows={2}
          maxLength={1000}
          onChange={(e) => {
            const note = e.target.value;
            onChange((x) => ({ ...x, note }));
          }}
        />
      </div>
    </div>
  );
}

/**
 * The ? next to the test name: how to run it, and what to watch from each side. iPad and desktop: a popover under
 * the button (tap anywhere else, Esc or Back closes it). iPhone: a bottom sheet.
 */
function HowTo({ definition: def }: { definition: TestDefinition }) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery('(max-width: 599.98px), (max-height: 499.98px)');
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<AdaptiveDialogHandle>(null);
  const popover = open && !phone;
  useBackLayer(popover, () => setOpen(false));
  useEffect(() => {
    if (!popover) return;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [popover]);
  const body = (
    <>
      <ol className={styles.howToSteps} data-ph-safe="">
        {def.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className={styles.watch} data-ph-safe="">
        <EyeIcon />
        {def.views.map((v) => v.watch).join(' · ')}
      </p>
    </>
  );
  return (
    <span ref={wrap} className={styles.howToWrap}>
      <button
        ref={button}
        type="button"
        className={styles.howToButton}
        aria-label={`How to run ${def.name}`}
        aria-expanded={open}
        aria-controls={popover ? 'test-how-to' : undefined}
        onClick={() => setOpen((o) => !o)}
        data-ph-capture-attribute-label="assessment_howto"
      >
        <span aria-hidden="true">?</span>
      </button>
      {popover ? (
        <div id="test-how-to" className={styles.howToPopover} role="dialog" aria-label="How to run it">
          <p className={styles.followTitle}>How to run it</p>
          {body}
        </div>
      ) : null}
      {open && phone ? (
        <AdaptiveDialog ref={sheet} historyId="test-how-to" title="How to run it" titleSafe subtitle={def.name} onClose={() => setOpen(false)}>
          <div className={styles.howToSheet}>{body}</div>
        </AdaptiveDialog>
      ) : null}
    </span>
  );
}

function CheckpointRow({ checkpoint: c, results, onRate }: { checkpoint: CheckpointDef; results: readonly CheckpointResult[]; onRate: (id: string, side: Side, s: Severity) => void }) {
  const sides: Side[] = c.sided ? ['L', 'R'] : ['none'];
  const seen = sides.some((s) => severityOf(results, c.id, s) !== 'normal');
  return (
    <>
      <p className={styles.checkpointLabel} data-ph-safe="">
        {seen ? <span className={styles.dot} aria-hidden="true" /> : null}
        {c.label}
      </p>
      <div className={styles.sideRows}>
        {sides.map((side) => {
          const current = severityOf(results, c.id, side);
          const name = side === 'none' ? c.label : `${c.label}, ${SIDE_WORD[side]}`;
          return (
            <div key={side} className={styles.sideRow}>
              {/* An unsided line keeps the same (empty) label column, so its control lines up with the L and R rows. */}
              <span className={styles.sideLabel} aria-hidden="true">{side === 'none' ? '' : side}</span>
              <div className={styles.severity} role="group" aria-label={name} title={c.guide ? `Slight: ${c.guide.slight}. Severe: ${c.guide.severe}.` : undefined}>
                {(['normal', 'slight', 'severe'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={styles.sevButton}
                    data-level={level}
                    aria-pressed={current === level}
                    data-ph-safe=""
                    // Tapping the chosen Slight or Severe again goes back to Normal.
                    onClick={() => onRate(c.id, side, level !== 'normal' && current === level ? 'normal' : level)}
                  >
                    {level === 'normal' ? 'Normal' : level === 'slight' ? 'Slight' : 'Severe'}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function MeasureField({ measure: m, entry, onChange }: { measure: MeasureDef; entry: TestEntry; onChange: (u: (e: TestEntry) => TestEntry) => void }) {
  const sides: Side[] = m.sided ? ['L', 'R'] : ['none'];
  const valueOf = (side: Side) => entry.measures.find((x) => x.measureId === m.id && x.side === side)?.value;
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(sides.map((s) => [s, valueOf(s)?.toString() ?? ''])));
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  return (
    <fieldset className={styles.measures} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <legend className={styles.kicker} data-ph-safe="">{m.label}</legend>
      {sides.map((side) => {
        const id = `measure-${m.id}-${side}`;
        const error = errors[side] ?? null;
        return (
          <div key={side}>
            <div className={styles.measureRow}>
              {side === 'none' ? null : (
                <span className={styles.sideLabel} aria-hidden="true">{side}</span>
              )}
              <input
                id={id}
                className={styles.measureInput}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint="done"
                aria-label={side === 'none' ? m.label : `${m.label}, ${SIDE_WORD[side]}`}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                value={text[side] ?? ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  setText((t) => ({ ...t, [side]: raw }));
                  const trimmed = raw.trim().replace(',', '.');
                  const n = Number(trimmed);
                  const bad = trimmed !== '' && (!/^\d+(\.\d+)?$/.test(trimmed) || n < m.min || n > m.max);
                  setErrors((x) => ({ ...x, [side]: bad ? `Enter a number from ${m.min} to ${m.max}.` : null }));
                  if (bad) return;
                  onChange((x) => {
                    const measures = x.measures.filter((v) => !(v.measureId === m.id && v.side === side));
                    if (trimmed !== '') measures.push({ measureId: m.id, side, value: n });
                    return { ...x, measures };
                  });
                }}
              />
              <span className={styles.caption} aria-hidden="true">{UNIT[m.unit]}</span>
            </div>
            {error ? (
              <p id={`${id}-error`} className={styles.measureError}>{error}</p>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}
