'use client';

import { useMemo, useState } from 'react';
import { MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD, WEEK_PATTERN_LABELS, addDays, groupNumber, normalizeHighDays, startOfWeek, validateWeekPlan, type HighDaysFrom, type IsoDate, type NutritionGoal, type WeekPattern } from '@caltracker/shared';
import { Button, ButtonLink, Card, ErrorText, TextAreaField, TextField, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import formStyles from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import { useAfterAction } from '@/lib/page-refresh';
import {
  MACROS,
  MACRO_LABEL,
  applyFix,
  dayKcal,
  draftFromRow,
  draftToPlan,
  fixChoices,
  floorFor,
  newDraft,
  planIssueLines,
  nextRadioIndex,
  previewOf,
  weekHasNoPreview,
  type Draft,
  type DraftErrors,
  type FixChoice,
  type Macro,
  type WeekPlanRow,
} from '@/lib/week-plan-editor';
import { planInEffect } from '@/lib/nutrition';
import { DayTile, Icon, KindChip, type IconName } from './week-plan-parts';
import { saveWeekPlan } from './week-plan-actions';
import { saveAutomation } from '../../../automations/actions';
import type { Reminder } from '@/lib/reminder-setting';
import styles from './week-plan.module.css';

const MODES: { key: WeekPattern; icon: IconName; text: string }[] = [
  { key: 'linear', icon: 'line', text: 'Linear: the same calories and macros every day of the week. Simple to follow and easy to track.' },
  { key: 'zigzag', icon: 'zigzag', text: 'Zigzag: calories and macros alternate between higher and lower days. The weekly total stays the same.' },
  { key: 'training_rest', icon: 'calendar', text: 'Training / rest: days with a scheduled workout get their own targets and rest days get theirs. The weekly total follows the calendar.' },
];
const FROM_MODES: { key: HighDaysFrom; label: string; hint: string }[] = [
  { key: 'weekdays', label: 'Same weekdays', hint: 'The same days every week.' },
  { key: 'scheduled', label: 'Follow scheduled workouts', hint: 'Higher days are the days with a scheduled workout (the first 3 in the week). A week with no workout is the same every day.' },
  { key: 'manual', label: 'Pick days myself', hint: 'Choose the higher dates for a week. Weeks without a pick follow the scheduled workouts.' },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const dayLabel = (iso: IsoDate, i: number) => `${DAYS[i]} ${Number(iso.slice(8))}`;
const kcalText = (n: number) => `${groupNumber(Math.round(n))} kcal`;
const bad = (text: string | undefined): FieldError | undefined => (text ? { code: 'week_plan_invalid', text } : undefined);

type Fixed = { line: string; changes: string[]; prev: Draft };

/**
 * Client profile > Nutrition > Weekly plan (N3, signed-off mockup v63 frames 4a-4d): Linear / Zigzag / Training-rest,
 * the week as seven day tiles, floor errors with fixes, Save. The daily goal is the client's (N1); this only sets how
 * the week moves around it. Days already past keep the plan they had (the plan applies from today).
 */
export function WeekPlanEditor({
  clientId,
  firstName,
  base,
  minCalories,
  plans,
  week,
  reminder,
}: {
  clientId: string;
  firstName: string;
  base: NutritionGoal;
  minCalories: number | null;
  plans: WeekPlanRow[];
  week: { today: IsoDate; monday: IsoDate; workouts: { date: IsoDate; name: string }[] };
  reminder: Reminder;
}) {
  const after = useAfterAction();
  const floor = floorFor(minCalories);
  const current = planInEffect(plans, week.today);
  const initial = useMemo<Draft>(() => (current ? draftFromRow(current, base) : { ...newDraft(base), pattern: 'linear' }), [current, base]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [openInfo, setOpenInfo] = useState<WeekPattern | null>(null);
  const [fixed, setFixed] = useState<Fixed | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const parsed = useMemo(() => draftToPlan(draft, base, week.today), [draft, base, week.today]);
  const fieldErrors: DraftErrors = parsed.ok ? {} : parsed.errors;
  const validation = useMemo(() => (parsed.ok ? validateWeekPlan(base, parsed.plan, floor) : null), [parsed, base, floor]);
  const issues = validation ? planIssueLines(validation.errors) : [];
  const fixes = useMemo(() => (validation && parsed.ok ? fixChoices(draft, base, validation.errors) : []), [validation, parsed, draft, base]);
  const trainingDates = useMemo(() => new Set(week.workouts.map((w) => w.date)), [week.workouts]);
  const preview = useMemo(() => (parsed.ok ? previewOf(base, parsed.plan, week.monday, trainingDates, floor) : null), [parsed, base, week.monday, trainingDates, floor]);
  const nextMonday = addDays(week.monday, 7);
  const nextPreview = useMemo(() => (parsed.ok ? previewOf(base, parsed.plan, nextMonday, trainingDates, floor) : null), [parsed, base, nextMonday, trainingDates, floor]);
  const [pickWeek, setPickWeek] = useState<IsoDate>(week.monday);
  const pickWeeks = useMemo(() => Array.from({ length: MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD + 1 }, (_, i) => addDays(startOfWeek(week.today), 7 * i)), [week.today]);

  const reason = !parsed.ok ? 'Fix the highlighted numbers first.' : issues.length > 0 ? 'Fix the floor error first.' : !dirty ? 'No changes to save.' : undefined;

  function edit(next: Draft) {
    setDraft(next);
    setSaved(false);
    setError(null);
    setFixed(null);
  }
  const setMacro = (group: 'extra' | 'training' | 'rest', m: Macro, v: string) => edit({ ...draft, [group]: { ...draft[group], [m]: v } });
  const toggleDate = (date: IsoDate) => {
    const has = draft.manualHighDates.includes(date);
    edit({ ...draft, manualHighDates: has ? draft.manualHighDates.filter((x) => x !== date) : [...draft.manualHighDates, date].sort() });
  };
  const toggleDay = (d: number) => {
    const has = draft.highDays.includes(d);
    edit({ ...draft, highDays: has ? draft.highDays.filter((x) => x !== d) : [...draft.highDays, d].sort((a, b) => a - b) });
  };

  function apply(c: FixChoice) {
    const out = applyFix(draft, c, base);
    if (out.changes.length === 0) return;
    const nextParsed = draftToPlan(out.draft, base);
    const next = nextParsed.ok ? previewOf(base, nextParsed.plan, week.monday, trainingDates, floor) : null;
    const lowest = next ? Math.min(...next.days.map((d) => d.calories)) : null;
    setDraft(out.draft);
    setSaved(false);
    setFixed({ prev: draft, changes: out.changes, line: lowest === null ? 'Fixed' : `Fixed: lowest day now ${kcalText(lowest)} (floor ${groupNumber(floor)})` });
  }

  async function save() {
    if (reason || !parsed.ok) return;
    setPending(true);
    setError(null);
    try {
      const r = await saveWeekPlan({ clientId, effectiveFrom: week.today, plan: parsed.plan, hintsOn: draft.hintsOn, positiveOn: draft.positiveOn, note: draft.note });
      if (!r.ok) setError({ code: r.code });
      else {
        setSaved(true);
        setFixed(null);
        await after();
      }
    } catch (e) {
      setError({ code: failureCode(e, 'week_plan_save_failed') });
    } finally {
      setPending(false);
    }
  }

  const grid = (group: 'extra' | 'training' | 'rest') => (
    <div className={styles.cols3}>
      {MACROS.map((m) => {
        const key = group === 'extra' ? m : (`${group}_${m}` as keyof DraftErrors);
        return (
          <TextField
            key={m}
            label={group === 'extra' ? `${MACRO_LABEL[m]} extra (g)` : `${MACRO_LABEL[m]} (g)`}
            inputMode="decimal"
            autoComplete="off"
            value={draft[group][m]}
            onChange={(e) => setMacro(group, m, e.target.value)}
            error={bad(fieldErrors[key])}
          />
        );
      })}
    </div>
  );

  const zig = draft.pattern === 'zigzag';
  const tr = draft.pattern === 'training_rest';
  const tiles = preview
    ? preview.days.map((d, i) => ({
        label: dayLabel(d.date, i),
        kind: d.kind,
        calories: d.calories,
        protein: d.protein,
        carbs: d.carbs,
        fat: d.fat,
        below: preview.belowFloor.includes(i),
        floor,
        ...(tr ? { workout: week.workouts.find((w) => w.date === d.date)?.name ?? 'No workout' } : {}),
      }))
    : [];

  return (
    <Card className={styles.card} id="week-plan" data-week-plan>
      <div className={styles.head}>
        <h2 className={styles.heading}>Weekly plan</h2>
        <span className={styles.spacer} />
        <span className={styles.note}>Applies from today. Days already past keep the plan they had.</span>
      </div>

      <div className={styles.seg} role="radiogroup" aria-label="Pattern">
        {MODES.map((m) => {
          const on = draft.pattern === m.key;
          return (
            <span key={m.key} className={cx(styles.segItem, on && styles.segOn)}>
              <button type="button" role="radio" aria-checked={on} className={styles.segBtn} onClick={() => edit({ ...draft, pattern: m.key })}>
                <Icon name={m.icon} />
                {WEEK_PATTERN_LABELS[m.key]}
              </button>
              <button
                type="button"
                className={styles.infoBtn}
                aria-expanded={openInfo === m.key}
                aria-label={`About ${WEEK_PATTERN_LABELS[m.key]}`}
                onClick={() => setOpenInfo(openInfo === m.key ? null : m.key)}
              >
                !
              </button>
            </span>
          );
        })}
      </div>
      {openInfo ? (
        <p className={styles.infoCard} role="note">
          {MODES.find((m) => m.key === openInfo)?.text}
        </p>
      ) : null}

      <div className={styles.body}>
        <div className={styles.left}>
          <div className={styles.panel}>
            <div className={styles.panelHead}>
              <h3 className={styles.sub}>Daily goal</h3>
              <ButtonLink href={`/calculators/macros?client=${clientId}`} variant="secondary" size="compact" phSafe>
                Recalculate
              </ButtonLink>
            </div>
            <p className={styles.numbers}>
              {kcalText(base.calories)} · P {groupNumber(base.protein)} · C {groupNumber(base.carbs)} · F {groupNumber(base.fat)} g
            </p>
            <p className={styles.note}>
              Lowest any day can be for {firstName || 'this client'}: {kcalText(floor)}.
            </p>
          </div>

          {draft.pattern === 'linear' ? (
            <div className={styles.panel}>
              <p className={styles.plain}>Every day uses the daily goal. Pick Zigzag or Training / rest to vary the week.</p>
            </div>
          ) : null}

          {zig ? (
            <>
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <h3 className={styles.sub}>Higher days</h3>
                  {draft.highDaysFrom === 'weekdays' ? <span className={styles.tag}>{normalizeHighDays(draft.highDays).length} of 1 to 3</span> : null}
                </div>
                <div className={styles.modes} role="radiogroup" aria-label="Which days are higher" data-high-days-from>
                  {FROM_MODES.map((m, mi) => (
                    <button
                      key={m.key}
                      type="button"
                      role="radio"
                      aria-checked={draft.highDaysFrom === m.key}
                      tabIndex={draft.highDaysFrom === m.key ? 0 : -1}
                      onKeyDown={(e) => {
                        const to = nextRadioIndex(e.key, mi, FROM_MODES.length);
                        const target = to === null ? undefined : FROM_MODES[to];
                        if (!target) return;
                        e.preventDefault();
                        edit({ ...draft, highDaysFrom: target.key });
                        const group = e.currentTarget.parentElement;
                        requestAnimationFrame(() => group?.querySelectorAll<HTMLElement>('[role="radio"]')[to as number]?.focus());
                      }}
                      className={cx(styles.modeBtn, draft.highDaysFrom === m.key && styles.modeOn)}
                      onClick={() => edit({ ...draft, highDaysFrom: m.key })}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <p className={styles.note}>{FROM_MODES.find((m) => m.key === draft.highDaysFrom)?.hint}</p>
                {draft.highDaysFrom === 'manual' ? (
                  <div data-manual-days>
                    <label className={styles.weekPick}>
                      <span className={styles.note}>Week</span>
                      <select value={pickWeek} onChange={(e) => setPickWeek(startOfWeek(e.target.value))} aria-label="Week to pick higher days for">
                        {pickWeeks.map((m, i) => (
                          <option key={m} value={m}>
                            {i === 0 ? 'This week' : i === 1 ? 'Next week' : `Week of ${Number(m.slice(8))} ${MONTHS[Number(m.slice(5, 7)) - 1]}`}
                            {draft.manualHighDates.filter((x) => startOfWeek(x) === m).length ? ` (${draft.manualHighDates.filter((x) => startOfWeek(x) === m).length} picked)` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    {weekHasNoPreview(pickWeek, week.monday) ? <p className={styles.note}>No preview for this week yet. Your picks are still saved.</p> : null}
                    <div className={styles.picker} role="group" aria-label="Higher days in the chosen week">
                      {DAYS.map((name, i) => {
                        const date = addDays(pickWeek, i);
                        const on = draft.manualHighDates.includes(date);
                        const past = date < week.today;
                        return (
                          <button
                            key={date}
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            disabled={past}
                            aria-label={`${name} ${Number(date.slice(8))}, ${on ? 'higher' : 'not picked'}${past ? ', already past' : ''}`}
                            className={cx(styles.dayBtn, on && styles.dayOn)}
                            onClick={() => toggleDate(date)}
                          >
                            {on ? (
                              <em className={styles.dayCheck}>
                                <Icon name="check" />
                              </em>
                            ) : null}
                            <Icon name={on ? 'up' : 'down'} className={on ? styles.arrowUp : styles.arrowDown} />
                            <b>{name}</b>
                            <small>{Number(date.slice(8))}</small>
                          </button>
                        );
                      })}
                    </div>
                    <p className={styles.note}>
                      {draft.manualHighDates.length === 0 ? 'No days picked yet.' : `Picked: ${draft.manualHighDates.map((d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`).join(', ')}.`}
                    </p>
                    {fieldErrors.manualDates ? <ErrorText code="week_plan_invalid">{fieldErrors.manualDates}</ErrorText> : null}
                  </div>
                ) : null}
                {draft.highDaysFrom === 'weekdays' ? (
                <div className={styles.picker} role="group" aria-label="Higher days">
                  {DAYS.map((name, i) => {
                    const n = i + 1;
                    const on = draft.highDays.includes(n);
                    const day = preview?.days[i];
                    return (
                      <button
                        key={name}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`${name}, ${on ? 'higher' : 'lower'} day${day ? `, ${kcalText(day.calories)}` : ''}`}
                        className={cx(styles.dayBtn, on && styles.dayOn)}
                        onClick={() => toggleDay(n)}
                      >
                        {on ? (
                          <em className={styles.dayCheck}>
                            <Icon name="check" />
                          </em>
                        ) : null}
                        <Icon name={on ? 'up' : 'down'} className={on ? styles.arrowUp : styles.arrowDown} />
                        <b>{name}</b>
                        <small>{day ? groupNumber(day.calories) : ''}</small>
                      </button>
                    );
                  })}
                </div>
                ) : null}
                {fieldErrors.highDays ? <ErrorText code="week_plan_invalid">{fieldErrors.highDays}</ErrorText> : null}
              </div>
              <div className={styles.panel}>
                <h3 className={styles.sub}>Extra on higher days</h3>
                {grid('extra')}
                <p className={styles.note}>Each macro 0 to 300 g. Lower days take back what is added, so the week stays the same.</p>
                {fieldErrors.extra ? <ErrorText code="week_plan_invalid">{fieldErrors.extra}</ErrorText> : null}
              </div>
            </>
          ) : null}

          {tr ? (
            <>
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <h3 className={styles.sub}>
                    <KindChip kind="training" />
                  </h3>
                  <span className={styles.note}>= {kcalText(kcalOfText(base, draft.training))}</span>
                </div>
                {grid('training')}
              </div>
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <h3 className={styles.sub}>
                    <KindChip kind="rest" />
                  </h3>
                  <span className={styles.note}>= {kcalText(kcalOfText(base, draft.rest))}</span>
                </div>
                {grid('rest')}
                <p className={styles.note}>
                  Training day means any workout is scheduled that day, cardio included. It does not need to be logged. Calories are 4 / 4 / 9 per gram of protein / carbs / fat.
                </p>
              </div>
            </>
          ) : null}

          {issues.length > 0 ? (
            <div className={styles.errBox} data-floor-error>
              {issues.map((t) => (
                <ErrorText key={t} code="week_plan_below_floor">
                  {t}
                </ErrorText>
              ))}
            </div>
          ) : null}

          {fixes.length > 0 ? (
            <div className={styles.panel} data-fix-this>
              <div className={styles.panelHead}>
                <h3 className={styles.sub}>Fix this</h3>
                <span className={styles.tag}>
                  {fixes.length} {fixes.length === 1 ? 'option' : 'options'}
                </span>
              </div>
              <div className={styles.fixes}>
                {fixes.map((c) => (
                  <div key={c.id} className={styles.fix} role="group" aria-label={`${c.title}. ${c.effect}${c.result ? `. Result: ${c.result}` : ''}`}>
                    <span className={styles.fixIcon}>
                      <Icon name={c.id === 'to_training_rest' ? 'calendar' : c.id === 'raise_base' ? 'up' : 'down'} />
                    </span>
                    <div className={styles.fixText}>
                      <b>
                        {c.title}
                        {c.recommended ? <span className={styles.rec}>Recommended</span> : null}
                      </b>
                      <span>{c.effect}</span>
                    </div>
                    {c.result ? <span className={styles.fixResult}>{c.result}</span> : null}
                    {c.id === 'raise_base' ? (
                      <ButtonLink href={`/calculators/macros?client=${clientId}`} variant="secondary" size="compact" phSafe>
                        Open calculator
                      </ButtonLink>
                    ) : (
                      <Button variant={c.recommended ? 'primary' : 'secondary'} size="compact" onClick={() => apply(c)} phSafe>
                        Apply
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <p className={styles.gr}>
                <Icon name="info" className={styles.inlineIcon} />
                The {groupNumber(floor)} kcal floor is a safety limit. Workouts only change which target a day gets; they never let a day sit below the floor.
              </p>
            </div>
          ) : null}

          {fixed ? (
            <div className={styles.fixedBox} role="status">
              <b className={styles.fixedLine}>
                <Icon name="check" className={styles.inlineIcon} />
                {fixed.line}
              </b>
              <div className={styles.chips}>
                <span className={styles.note}>What changed</span>
                {fixed.changes.map((c) => (
                  <span key={c} className={styles.chg}>
                    {c}
                  </span>
                ))}
                <span className={styles.spacer} />
                <Button variant="quiet" size="compact" onClick={() => edit(fixed.prev)} phSafe>
                  Undo
                </Button>
              </div>
            </div>
          ) : null}

          <div className={styles.panel}>
            <h3 className={styles.sub}>Messages to {firstName || 'the client'}</h3>
            <Switch label="Show week hints" on={draft.hintsOn} onChange={(v) => edit({ ...draft, hintsOn: v })} text="Off by default. The client sees rest-of-week hints only when this is on." />
            <Switch label="Positive messages" on={draft.positiveOn} onChange={(v) => edit({ ...draft, positiveOn: v })} text="On by default. Short praise when a logged day or week lands on target." />
            <TextAreaField label="Note to the client (optional)" rows={2} maxLength={280} value={draft.note} onChange={(e) => edit({ ...draft, note: e.target.value })} hint={`${draft.note.length} of 280`} />
          </div>

          {zig ? <ReminderSwitches clientId={clientId} firstName={firstName} initial={reminder} /> : null}

          <div className={styles.actions}>
            <Button variant="primary" pending={pending} disabled={Boolean(reason)} disabledReason={reason} onClick={() => void save()} phSafe>
              Save plan
            </Button>
            <Button variant="secondary" disabled={!dirty || pending} onClick={() => { edit(initial); }} phSafe>
              Cancel
            </Button>
            {saved ? (
              <span className={styles.saved} role="status">
                <Icon name="check" className={styles.inlineIcon} />
                Saved. {firstName || 'The client'} is told about the new plan.
              </span>
            ) : null}
          </div>
          {error ? <ErrorText code={error.code} /> : null}
        </div>

        <div className={styles.right}>
          <div className={styles.panel}>
            <h3 className={styles.sub}>{tr ? `This week from ${firstName ? `${firstName}’s` : 'the'} calendar` : 'Preview'}</h3>
            {preview ? (
              <>
                <div className={styles.days} data-week-preview>
                  {tiles.map((t) => (
                    <DayTile key={t.label} d={t} />
                  ))}
                </div>
                <Summary tr={tr} preview={preview} floor={floor} />
                {zig && draft.highDaysFrom !== 'weekdays' && nextPreview ? (
                  <div data-next-week-preview>
                    <h3 className={styles.sub}>Next week</h3>
                    <div className={styles.days}>
                      {nextPreview.days.map((d, i) => (
                        <DayTile key={d.date} d={{ label: dayLabel(d.date, i), kind: d.kind, calories: d.calories, protein: d.protein, carbs: d.carbs, fat: d.fat, below: nextPreview.belowFloor.includes(i), floor }} />
                      ))}
                    </div>
                    <p className={styles.note}>
                      Week total {kcalText(nextPreview.total)}. {nextPreview.days.some((d) => d.kind === 'higher') ? 'Higher days come from the schedule and your picks.' : 'No scheduled workout yet, so every day is the same.'}
                    </p>
                  </div>
                ) : null}
              </>
            ) : (
              <p className={styles.plain}>Fix the highlighted numbers to see the week.</p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

const kcalOfText = (base: NutritionGoal, g: Record<Macro, string>) =>
  dayKcal(base, { protein: Number(g.protein) || 0, carbs: Number(g.carbs) || 0, fat: Number(g.fat) || 0 });

/**
 * Zigzag only (energy loop E7): "Also remind the client the next morning" is the existing A1 follow-up for a planned
 * workout not logged yesterday (save_automation_setting 'missed_session', this client only). Off by default; saves at once,
 * apart from Save plan. The client's text is the existing one.
 */
export function ReminderSwitches({ clientId, firstName, initial }: { clientId: string; firstName: string; initial: Reminder }) {
  const after = useAfterAction();
  const [state, setState] = useState<Reminder>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  async function save(next: Reminder) {
    const prev = state;
    setState(next);
    setPending(true);
    setError(null);
    try {
      const r = await saveAutomation({ clientId, key: 'missed_session', enabled: next.enabled, params: { push: next.push }, wording: next.wording });
      if (!r.ok) {
        setState(prev);
        setError({ code: r.code });
        return;
      }
      await after();
    } catch (e) {
      setState(prev);
      setError({ code: failureCode(e, 'automation_save_failed') });
    } finally {
      setPending(false);
    }
  }
  return (
    <div className={styles.panel} data-reminder>
      <h3 className={styles.sub}>Reminder for {firstName || 'the client'}</h3>
      <Switch
        label="Also remind the client the next morning"
        on={state.enabled}
        disabled={pending}
        onChange={(v) => void save({ ...state, enabled: v })}
        text="Off by default. If a planned workout is not logged, the client sees a card the next morning offering to move it."
      />
      {state.enabled ? (
        <Switch
          label="Send as a push"
          on={state.push}
          disabled={pending}
          onChange={(v) => void save({ ...state, push: v })}
          text="Also sends a notification, within the client's own notification settings."
        />
      ) : null}
      {error ? <ErrorText code={error.code} /> : null}
    </div>
  );
}

function Switch({ label, on, onChange, text, disabled = false }: { label: string; on: boolean; onChange: (v: boolean) => void; text: string; disabled?: boolean }) {
  return (
    <div className={formStyles.switchRow}>
      <span className={formStyles.switchText}>
        <span className={formStyles.switchLabel}>{label}</span>
        <span className={styles.note}>{text}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={formStyles.switch} onClick={() => onChange(!on)}>
        <span className={formStyles.srOnly}>{on ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}

function Summary({ tr, preview, floor }: { tr: boolean; preview: NonNullable<ReturnType<typeof previewOf>>; floor: number }) {
  const days = preview.days;
  const under = preview.belowFloor.length;
  const kinds = [...new Set(days.map((d) => d.kind))];
  return (
    <>
      <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{tr ? 'Kind' : 'Day'}</th>
            {tr ? null : <th scope="col">Kind</th>}
            {tr ? <th scope="col" className={styles.r}>Days</th> : null}
            <th scope="col" className={styles.r}>kcal</th>
            <th scope="col" className={styles.r}>P g</th>
            <th scope="col" className={styles.r}>C g</th>
            <th scope="col" className={styles.r}>F g</th>
          </tr>
        </thead>
        <tbody>
          {tr
            ? kinds.map((k) => {
                const sample = days.find((d) => d.kind === k)!;
                const n = days.filter((d) => d.kind === k).length;
                return (
                  <tr key={k}>
                    <td><KindChip kind={k} /></td>
                    <td className={styles.r}>{n}</td>
                    <td className={styles.r}>{groupNumber(sample.calories)}</td>
                    <td className={styles.r}>{sample.protein}</td>
                    <td className={styles.r}>{sample.carbs}</td>
                    <td className={styles.r}>{sample.fat}</td>
                  </tr>
                );
              })
            : days.map((d, i) => (
                <tr key={d.date}>
                  <td><b>{dayLabel(d.date, i)}</b></td>
                  <td><KindChip kind={d.kind} /></td>
                  <td className={cx(styles.r, preview.belowFloor.includes(i) && styles.belowNum)}>
                    {preview.belowFloor.includes(i) ? <Icon name="alert" className={styles.inlineIcon} /> : null} {groupNumber(d.calories)}
                  </td>
                  <td className={styles.r}>{d.protein}</td>
                  <td className={styles.r}>{d.carbs}</td>
                  <td className={styles.r}>{d.fat}</td>
                </tr>
              ))}
        </tbody>
      </table>
      </div>
      <div className={styles.total}>
        <span>Week total</span>
        <b>{kcalText(preview.total)}</b>
        <span className={styles.spacer} />
        <span className={styles.note}>
          {preview.total === preview.baseWeek ? '= 7 x the daily goal' : `${preview.total > preview.baseWeek ? '+' : '−'}${groupNumber(Math.abs(preview.total - preview.baseWeek))} kcal against 7 x the daily goal`}
        </span>
      </div>
      <p className={styles.note} data-floor-note>
        Floor {groupNumber(floor)} kcal a day: {under === 0 ? <span className={styles.ok}>met on all 7 days</span> : <span className={styles.below}>not met on {under} {under === 1 ? 'day' : 'days'}</span>}
      </p>
    </>
  );
}
