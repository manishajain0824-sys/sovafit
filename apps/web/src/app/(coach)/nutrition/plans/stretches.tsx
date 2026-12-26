'use client';

import { useCallback, useEffect, useState } from 'react';
import { TEMP_GOAL_LABEL_MAX, addDays, diffDays, groupNumber, type ErrorCode, type IsoDate, type WeekPlan } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import { Button, ErrorText, TextField } from '@/components/ui';
import { goalEdit, type CalorieFigures } from '@/lib/client-calories';
import { belowMinimumText, clashOf, datesProblem, dayMonth, spanWords, stretchLine, stretchName, stretchPlanCaption, stretchRange, stretchWords, stretchZigzag, type StretchWords, type TempGoalRow, type TempGoalsData } from '@/lib/temp-goals';
import { endTempGoal, loadTempGoals, saveTempGoal, type StretchClash } from '../../clients/[clientId]/nutrition-tab/temp-goal-actions';
import styles from './plans.module.css';

const APOS = '’';
const LINEAR: WeekPlan = { pattern: 'linear' };

type Form = {
  /** The stretch being changed; null = a new one. */
  row: TempGoalRow | null;
  /** Already started: only the To date can move, and only to an earlier day. */
  started: boolean;
  from: string;
  to: string;
  label: string;
  kcal: string;
  pattern: 'linear' | 'zigzag';
  touched: boolean;
};

const group = (v: string) => { const d = v.replace(/,/g, ''); return /^\d+$/.test(d) ? groupNumber(Number(d)) : v; };

/** A new stretch: two weeks from today, or right after the stretches already in the way. The goal is the coach's to type. */
function newForm(d: TempGoalsData): Form {
  let from = d.today;
  for (let hit = clashOf(d.rows, from, addDays(from, 13), null); hit; hit = clashOf(d.rows, from, addDays(from, 13), null)) from = addDays(hit.endsOn, 1);
  return { row: null, started: false, from, to: addDays(from, 13), label: '', kcal: '', pattern: d.plan.pattern === 'zigzag' ? 'zigzag' : 'linear', touched: false };
}
const formOf = (r: TempGoalRow, today: IsoDate): Form => ({
  row: r, started: r.startsOn <= today,
  from: r.startsOn, to: r.endsOn, label: r.label ?? '', kcal: r.targets.calories === null ? '' : groupNumber(r.targets.calories),
  pattern: r.plan.pattern === 'zigzag' ? 'zigzag' : 'linear', touched: false,
});

const Warn = ({ children }: { children: string }) => (
  <p className={cx(styles.hint, styles.intakeWarn)} data-testid="stretch-warning">
    <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.msgIcon}><path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1" /></svg>
    {children}
  </p>
);

/**
 * "Only some weeks" of the Edit calories drawer: other calories from one date to another, by themselves over the day after.
 * The normal goal and week plan are never touched. Returns the pieces the drawer places around its BMR card.
 */
export function useStretches({ clientId, firstName, goal, figures, openId, onChanged }: {
  clientId: string;
  firstName: string;
  goal: number | null;
  figures: CalorieFigures | null;
  /** Opens on this stretch (the Energy card's Edit). */
  openId?: string | null | undefined;
  /** A stretch was saved, shortened or removed. */
  onChanged?: (() => void) | undefined;
}) {
  const [data, setData] = useState<TempGoalsData | null>(null);
  const [loadError, setLoadError] = useState<ErrorCode | null>(null);
  const [some, setSome] = useState(openId != null);
  const [edited, setEdited] = useState<Form | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [clash, setClash] = useState<StretchClash | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null);

  const load = useCallback(async (open: string | null) => {
    setLoadError(null);
    const out = await loadTempGoals(clientId).catch(() => ({ ok: false as const, code: 'temp_goals_load_failed' as const }));
    if (!out.ok) return setLoadError(out.code);
    setData(out.data);
    const row = open === null ? undefined : out.data.rows.find((r) => r.id === open);
    // A late answer never puts back what the coach already changed.
    if (row) setEdited((now) => (now?.touched ? now : formOf(row, out.data.today)));
    // The stretch it was opened on is gone: the list shows what is left, not an empty new form.
    else if (open !== null) setSome(false);
  }, [clientId]);
  useEffect(() => {
    // Reading the server's rows; nothing is set before the answer is in, except clearing an old error.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(openId ?? null);
  }, [load, openId]);

  const f = edited ?? (data ? newForm(data) : null);
  const set = (patch: Partial<Form>) => {
    if (!f) return;
    setError(null);
    setClash(null);
    setEdited({ ...f, ...patch, touched: true });
  };
  const show = (form: Form | null, on = true) => {
    setError(null);
    setClash(null);
    setAsking(null);
    setNote(null);
    setEdited(form);
    setSome(on);
  };

  const problem = f && data && !f.started ? datesProblem(f.from, f.to, data.today) : null;
  const shortenBad = f !== null && data !== null && f.started && (!f.to || f.to < data.today || f.to > f.row!.endsOn);
  const datesOk = f !== null && problem === null && !shortenBad;
  const span = datesOk ? spanWords(diffDays(f.from, f.to) + 1) : 'these weeks';
  const kcal = f ? goalEdit(f.kcal, null).kcal : null;
  const kcalOk = kcal !== null && kcal <= 10000;
  const plan: WeekPlan = !f || !data || f.pattern === 'linear' ? LINEAR : f.row?.plan.pattern === 'zigzag' ? f.row.plan : stretchZigzag(data.plan);
  const words: StretchWords | null = f && data && datesOk && kcal !== null
    ? stretchWords({ kcal, plan, base: f.started && f.row ? f.row.targets : data.base, from: f.from, to: f.to, floor: data.floor, figures })
    : null;
  const hit = clash ?? (f && data && datesOk && !f.started ? clashOf(data.rows, f.from, f.to, f.row?.id ?? null) : null);
  const canSave = datesOk && kcalOk && !hit && (!f.started || f.to < f.row!.endsOn);

  const save = async () => {
    if (!f || !canSave || kcal === null) return;
    setPending(true);
    setError(null);
    const failed = { ok: false as const, code: 'temp_goal_save_failed' as const };
    if (f.started && f.row) {
      const out = await endTempGoal(clientId, f.row.id, f.to).catch(() => failed);
      setPending(false);
      if (!out.ok) { setError(out.code); return void load(null); }
      show(null, false);
    } else {
      const out = await saveTempGoal({ clientId, id: f.row?.id ?? null, startsOn: f.from, endsOn: f.to, calories: kcal, label: f.label, plan }).catch(() => failed);
      setPending(false);
      if (!out.ok) {
        if ('clash' in out && out.clash) setClash(out.clash);
        else setError(out.code);
        return void load(null);
      }
      show(null, false);
      // The database's own answer, when this screen had not already warned (the client's minimum changed meanwhile, say).
      if (out.underMinimum && !words?.belowMinimum) setNote({ text: belowMinimumText(out.floor).replace(' You can still save it.', ''), warn: true });
    }
    onChanged?.();
    await load(null);
  };

  const remove = async (r: TempGoalRow) => {
    setPending(true);
    setError(null);
    setNote(null);
    const out = await endTempGoal(clientId, r.id, null).catch(() => ({ ok: false as const, code: 'temp_goal_remove_failed' as const }));
    setPending(false);
    setAsking(null);
    if (out.ok) {
      if (edited?.row?.id === r.id) show(null, false);
      if (out.stillToday) setNote({ text: `${stretchName(r)} ends on ${dayMonth(out.stillToday)}. ${firstName}${APOS}s time zone isn${APOS}t known, so that day keeps its ${groupNumber(r.targets.calories ?? 0)} kcal. The normal goal is back on ${dayMonth(addDays(out.stillToday, 1))}.`, warn: false });
      onChanged?.();
    } else setError(out.code);
    await load(null);
  };

  const moveFrom = (from: string) => {
    // The length stays when From moves, so To never ends up before it.
    const keep = f && datesProblem(f.from, f.to, f.from) === null && datesProblem(from, from, from) === null;
    set({ from, ...(keep ? { to: addDays(from, diffDays(f.from, f.to)) } : {}) });
  };

  // An opened stretch that was not changed makes way for a new one, so new dates never overwrite it; typed changes stay.
  const openSome = () => (edited?.row && !edited.touched ? show(null) : (setNote(null), setSome(true)));

  const applies = (
    <div className={styles.field}>
      <span className={styles.label} id="applies-to">Applies to</span>
      <div className={cx(styles.pillSeg, styles.appliesSeg)} role="group" aria-labelledby="applies-to">
        <button type="button" className={styles.pillSegBtn} aria-pressed={!some} disabled={pending} onClick={() => setSome(false)} data-testid="applies-every">Every week</button>
        <button type="button" className={styles.pillSegBtn} aria-pressed={some} disabled={pending} onClick={openSome} data-testid="applies-some">Only some weeks</button>
      </div>
    </div>
  );

  const failedBox = loadError !== null ? (
    <div data-testid="stretches-failed"><ErrorText code={loadError} /><button type="button" className={styles.link} onClick={() => void load(openId ?? null)}>Try again</button></div>
  ) : null;

  const lockRest = f?.started ?? false;
  const top = f && data ? (
    <>
      {f.row ? <p className={styles.hint} data-testid="stretch-changing"><b className={styles.stretchStrong}>Changing {stretchName(f.row)}</b></p> : null}
      <div className={styles.stretchDates}>
        <TextField label="From" type="date" min={data.today} max={addDays(data.today, 366)} value={f.from} disabled={lockRest} onChange={(e) => moveFrom(e.target.value)} data-testid="stretch-from" />
        <TextField label="To" type="date" min={lockRest ? data.today : f.from || data.today} max={lockRest ? f.row!.endsOn : f.from ? addDays(f.from, 27) : undefined} value={f.to} onChange={(e) => set({ to: e.target.value })} data-testid="stretch-to" />
        <div className={styles.stretchLength}>
          <span className={styles.label}>Length</span>
          <span data-testid="stretch-length">{f.from && f.to && f.to >= f.from ? `${diffDays(f.from, f.to) + 1} ${f.from === f.to ? 'day' : 'days'}` : '–'}</span>
        </div>
      </div>
      <p className={cx(styles.hint, ((problem !== null && problem !== 'empty') || shortenBad) && styles.stretchBad)} data-testid="stretch-dates-hint">
        {lockRest ? 'Change the To date to today or later; days already eaten keep the numbers they had.' : `Up to 4 weeks, starting from today (${dayMonth(data.today)}) or later.`}
      </p>
      {hit ? (
        <ErrorText code="temp_goal_overlap" className={styles.stretchClash} safe={false}>
          <b>These dates overlap another stretch.</b> {stretchRange({ startsOn: f.from, endsOn: f.to })} clashes with {hit.label ? `${hit.label} (${stretchRange(hit)})` : stretchRange(hit)}. Change the dates, or edit that one.
        </ErrorText>
      ) : null}
      <TextField label="Label (optional) · Your client sees this" maxLength={TEMP_GOAL_LABEL_MAX} value={f.label} disabled={lockRest} onChange={(e) => set({ label: e.target.value })} autoComplete="off" data-testid="stretch-label" />
    </>
  ) : failedBox ?? <p className={styles.hint} data-testid="stretches-loading">Loading…</p>;

  const caption = stretchPlanCaption(plan);
  const bottom = f && data ? (
    <>
      <TextField label={`Goal for ${span} (kcal)`} inputMode="numeric" value={f.kcal} disabled={lockRest} onChange={(e) => set({ kcal: e.target.value })} onBlur={() => { if (group(f.kcal) !== f.kcal) setEdited({ ...f, kcal: group(f.kcal) }); }} autoComplete="off" data-testid="stretch-goal" />
      {/* A started stretch's goal can't change any more, so nothing to warn about while shortening it. */}
      {(lockRest ? [] : (words?.warnings ?? [])).map((w) => <Warn key={w}>{w}</Warn>)}
      <div className={styles.field}>
        <label className={styles.label} htmlFor="stretch-plan">Week plan for {span}</label>
        {caption ? <span className={styles.hint} data-testid="stretch-plan-caption">{caption}</span> : null}
        <select id="stretch-plan" className={styles.select} value={f.pattern} disabled={lockRest} onChange={(e) => set({ pattern: e.target.value === 'zigzag' ? 'zigzag' : 'linear' })} data-testid="stretch-plan">
          <option value="linear">Linear</option>
          <option value="zigzag">Zigzag</option>
        </select>
      </div>
      {datesOk ? (
        <p className={styles.hint} data-testid="stretch-after">
          <b className={styles.stretchStrong}>Back to normal on {dayMonth(addDays(f.to, 1))} by itself.</b> Nothing to undo. {firstName}{APOS}s normal goal{goal !== null ? ` (${groupNumber(goal)})` : ''} and week plan are not changed, so there is no reset notice.
        </p>
      ) : null}
      {error ? <ErrorText code={error} /> : null}
    </>
  ) : null;

  const rows = data?.rows ?? [];
  const started = (r: TempGoalRow) => data !== null && r.startsOn <= data.today;
  const list = (
    <>
      {!some && loadError ? failedBox : null}
      {!some && error ? <ErrorText code={error} /> : null}
      {note ? (note.warn ? <Warn>{note.text}</Warn> : <p className={cx(styles.hint, styles.recalcBox)} role="status" data-testid="stretch-note">{note.text}</p>) : null}
      {rows.length > 0 && !(some && hit) ? (
        <div className={styles.field} data-testid="coming-up">
          <span className={styles.label}>Coming up</span>
          <ul className={styles.stretchList}>
            {rows.map((r) => (
              <li key={r.id} data-asking={asking === r.id || undefined} data-testid="stretch-row">
                <span className={styles.stretchText}>
                  <b>{stretchLine(r)}</b>
                  {started(r) ? <span className={styles.hint}>Started. Past days keep their numbers.</span> : null}
                </span>
                {asking === r.id ? (
                  <span className={styles.stretchActs} role="group" aria-label={`Remove ${stretchName(r)}?`}>
                    <span>Remove {stretchName(r)}?</span>
                    <button type="button" disabled={pending} onClick={() => void remove(r)} data-testid="stretch-remove-yes">Remove</button> ·{' '}
                    <button type="button" disabled={pending} onClick={() => setAsking(null)} data-testid="stretch-remove-no">Keep</button>
                  </span>
                ) : (
                  <span className={styles.stretchActs}>
                    {started(r) && data && r.endsOn <= data.today ? null : (
                      <><button type="button" disabled={pending} aria-label={`${started(r) ? 'Shorten' : 'Edit'} ${stretchName(r)}`} onClick={() => show(formOf(r, data!.today))} data-testid="stretch-edit">{started(r) ? 'Shorten' : 'Edit'}</button> · </>
                    )}
                    <button type="button" disabled={pending} aria-label={`Remove ${stretchName(r)}`} onClick={() => { setNote(null); setAsking(r.id); }} data-testid="stretch-remove">Remove</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {rows.some(started) ? <span className={styles.hint}>Shorten = change the To date to today or later; days already eaten keep the numbers they had.</span> : null}
        </div>
      ) : null}
    </>
  );

  const saveButton = (
    <Button onClick={() => void save()} pending={pending} disabled={!canSave} disabledReason={hit ? 'These dates overlap another stretch' : !datesOk ? 'Check the dates' : !kcalOk ? 'Enter a goal' : 'Pick an earlier To date'} phSafe data-testid="stretch-save">
      Save for {span}
    </Button>
  );

  return { some, applies, top, bottom, list, saveButton, kcal, words, span, pending, dirty: edited?.touched ?? false, showForm: () => setSome(true) };
}
