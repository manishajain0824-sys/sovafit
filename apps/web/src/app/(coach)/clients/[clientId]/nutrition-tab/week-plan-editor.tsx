'use client';

import { useMemo, useState } from 'react';
import { MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD, WEEK_PATTERN_LABELS, addDays, dailyLimits, goalAtKcal, groupNumber, levelRatio, normalizeHighDays, recommendedRange, startOfWeek, validateWeekPlan, type HighDaysFrom, type IsoDate, type MacroGrams, type NutritionGoal, type WeekPattern } from '@caltracker/shared';
import { Button, ButtonLink, Card, ErrorText, TextAreaField, TextField, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import formStyles from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import { useAfterAction } from '@/lib/page-refresh';
import {
  MACROS,
  MACRO_LABEL,
  dayKcal,
  draftFromRow,
  draftToPlan,
  floorFor,
  newDraft,
  planIssueLines,
  nextRadioIndex,
  previewOf,
  shownHighDays,
  toggleManualDate,
  typedExtra,
  weekHasNoPreview,
  type Draft,
  type DraftErrors,
  type Macro,
  type WeekPlanRow,
} from '@/lib/week-plan-editor';
import { GOAL_KEYS, goalAt, goalErrors, goalOf, goalText, goalTyped, settleGoal, type GoalKey } from '@/lib/daily-calories-draft';
import { planInEffect } from '@/lib/nutrition';
import { LevelCard, type ChipState, type LevelChoice } from './week-plan-level-card';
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
  { key: 'weekdays', label: 'Same days every week', hint: 'The same days every week.' },
  { key: 'scheduled', label: 'Workout days', hint: 'Higher days are the days with a scheduled workout (the first 3 in the week). A week with no workout is the same every day.' },
  { key: 'manual', label: 'I pick each week', hint: 'Choose the higher dates for a week. Weeks without a pick follow the scheduled workouts.' },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** Said by screen readers for the day buttons, which show "Mon" or, with large text on a phone, "M". */
const DAYS_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const dayLabel = (iso: IsoDate, i: number) => `${DAYS[i]} ${Number(iso.slice(8))}`;
const kcalText = (n: number) => `${groupNumber(Math.round(n))} kcal`;
const goalLine = (g: NutritionGoal) => `${kcalText(g.calories)} · P ${groupNumber(g.protein)} · C ${groupNumber(g.carbs)} · F ${groupNumber(g.fat)} g`;
const NO_EXTRA: MacroGrams = { protein: 0, carbs: 0, fat: 0 };
const NO_DAYS: readonly number[] = [];
/** The first says it itself; the second can be a lost connection, where nobody knows yet what was saved. */
const BOTH_IN_MESSAGE: readonly string[] = ['daily_calories_save_failed', 'week_plan_save_failed'];
const bad = (text: string | undefined): FieldError | undefined => (text ? { code: 'week_plan_invalid', text } : undefined);

/**
 * Client profile > Nutrition > Weekly plan (N3, signed-off mockup v63 frames 4a-4d): Linear / Zigzag / Training-rest,
 * the week as seven day tiles, Save. A day under the recommended lowest is warned about, never blocked. The daily calories (the client's
 * goal) can be moved here too; they are saved together with the plan, both or neither. Days already past keep the plan they had (the plan applies from today).
 */
export function WeekPlanEditor({
  clientId,
  firstName,
  base: savedGoal,
  minCalories,
  maintenance,
  weightKg,
  plans,
  week,
  reminder,
}: {
  clientId: string;
  firstName: string;
  base: NutritionGoal;
  minCalories: number | null;
  /** For the recommended highest; null when there is not enough to work them out. */
  maintenance: number | null;
  weightKg: number | null;
  plans: WeekPlanRow[];
  week: { today: IsoDate; monday: IsoDate; workouts: { date: IsoDate; name: string }[] };
  reminder: Reminder;
}) {
  const after = useAfterAction();
  const floor = floorFor(minCalories);
  const current = planInEffect(plans, week.today);
  const initial = useMemo<Draft>(() => (current ? draftFromRow(current, savedGoal) : { ...newDraft(savedGoal), pattern: 'linear' }), [current, savedGoal]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [openInfo, setOpenInfo] = useState<WeekPattern | null>(null);
  const [group, setGroup] = useState<LevelChoice>('high');
  // The proportion of protein, carbs and fat the level keeps: what is typed, not what rounding left.
  const [ratio, setRatio] = useState<MacroGrams>(() => levelRatio(typedExtra(initial.extra)));
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);

  // New saved numbers (a save, or the client's goal changed): follow them, and keep plan edits not saved yet.
  const savedKey = JSON.stringify([savedGoal, initial]);
  const [seen, setSeen] = useState({ key: savedKey, initial });
  if (seen.key !== savedKey) {
    setSeen({ key: savedKey, initial });
    const untouched = JSON.stringify(draft) === JSON.stringify(seen.initial);
    setDraft(untouched ? initial : { ...draft, goal: null, ...(draft.pattern === 'training_rest' ? {} : { training: initial.training, rest: initial.rest }) });
  }

  // Everything below works on the daily calories as they are being edited.
  const goalValue = goalOf(draft.goal, savedGoal);
  const goalKey = JSON.stringify(goalValue);
  const base = useMemo<NutritionGoal>(() => JSON.parse(goalKey) as NutritionGoal, [goalKey]);
  const goalErrs = goalErrors(draft.goal);
  const goalBad = Object.keys(goalErrs).length > 0;
  const linear = draft.pattern === 'linear';
  const choice: LevelChoice = linear ? 'daily' : group;

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const parsed = useMemo(() => draftToPlan(draft, base, week.today), [draft, base, week.today]);
  const fieldErrors: DraftErrors = parsed.ok ? {} : parsed.errors;
  const validation = useMemo(() => (parsed.ok ? validateWeekPlan(base, parsed.plan, 0) : null), [parsed, base]);
  const issues = validation ? planIssueLines(validation.errors) : [];
  const trainingDates = useMemo(() => new Set(week.workouts.map((w) => w.date)), [week.workouts]);
  const preview = useMemo(() => (parsed.ok ? previewOf(base, parsed.plan, week.monday, trainingDates, floor) : null), [parsed, base, week.monday, trainingDates, floor]);
  const nextMonday = addDays(week.monday, 7);
  const nextPreview = useMemo(() => (parsed.ok ? previewOf(base, parsed.plan, nextMonday, trainingDates, floor) : null), [parsed, base, nextMonday, trainingDates, floor]);
  const [pickWeek, setPickWeek] = useState<IsoDate>(week.monday);
  const pickWeeks = useMemo(() => Array.from({ length: MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD + 1 }, (_, i) => addDays(startOfWeek(week.today), 7 * i)), [week.today]);

  const range = recommendedRange({ floor, maintenance, weightKg });

  const reason = !parsed.ok || goalBad ? 'Fix the highlighted numbers first.' : issues.length > 0 ? 'Fix the highlighted problem first.' : !dirty ? 'No changes to save.' : undefined;

  const [goalInSave, setGoalInSave] = useState(false);
  function edit(next: Draft) {
    setDraft(next);
    setSaved(false);
    setError(null);
  }
  const setMacro = (which: 'extra' | 'training' | 'rest', m: Macro, v: string) => {
    const next = { ...draft, [which]: { ...draft[which], [m]: v } };
    // Typed grams set the proportion the level keeps (all zero keeps the last one).
    if (which === 'extra' && MACROS.some((k) => typedExtra(next.extra)[k] > 0)) setRatio(levelRatio(typedExtra(next.extra)));
    edit(next);
  };
  const setExtra = (g: MacroGrams) => edit({ ...draft, extra: { protein: String(g.protein), carbs: String(g.carbs), fat: String(g.fat) } });
  const pickChoice = (next: LevelChoice) => {
    setGroup(next);
    // Its boxes go away: a number that cannot be read must not stay behind them.
    const goal = settleGoal(draft.goal, savedGoal);
    if (goal !== draft.goal) edit({ ...draft, goal });
  };
  const toggleDay = (d: number) => {
    const has = draft.highDays.includes(d);
    edit({ ...draft, highDays: has ? draft.highDays.filter((x) => x !== d) : [...draft.highDays, d].sort((a, b) => a - b) });
  };

  async function save() {
    if (reason || !parsed.ok) return;
    setPending(true);
    setError(null);
    setGoalInSave(draft.goal !== null);
    try {
      const r = await saveWeekPlan({ clientId, effectiveFrom: week.today, plan: parsed.plan, hintsOn: draft.hintsOn, positiveOn: draft.positiveOn, note: draft.note, goal: draft.goal ? goalValue : null });
      if (!r.ok) setError({ code: r.code });
      else {
        setSaved(true);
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

  const goalGrid = (
    <div className={styles.cols4}>
      {GOAL_KEYS.map((k: GoalKey) => (
        <TextField
          key={k}
          label={k === 'calories' ? 'Calories (kcal)' : `${MACRO_LABEL[k]} (g)`}
          inputMode={k === 'calories' ? 'numeric' : 'decimal'}
          autoComplete="off"
          value={(draft.goal?.text ?? goalText(savedGoal))[k]}
          onChange={(e) => edit({ ...draft, goal: goalTyped(draft.goal, savedGoal, k, e.target.value) })}
          error={bad(goalErrs[k])}
        />
      ))}
    </div>
  );

  const zig = draft.pattern === 'zigzag';
  const tr = draft.pattern === 'training_rest';
  // The week the bars show: the picked one for "I pick each week", else this week.
  const shownMonday = draft.highDaysFrom === 'manual' ? pickWeek : week.monday;
  const high = shownHighDays(draft, shownMonday, trainingDates);
  const stored = normalizeHighDays(draft.highDays).length;
  const higherCount = draft.highDaysFrom === 'weekdays' ? Math.min(3, Math.max(1, high.length)) : high.length || Math.min(3, Math.max(1, stored));
  const limitDays = draft.highDaysFrom === 'weekdays' ? higherCount : 3;
  const extraGrams = typedExtra(draft.extra);
  const extraBad = Boolean(fieldErrors.protein || fieldErrors.carbs || fieldErrors.fat);
  // The ends of the daily level: worked out from where the change started, so they stay the same during a drag.
  const levelFrom = draft.goal?.from ?? savedGoal;
  const levelExtra = zig ? extraGrams : NO_EXTRA;
  const mostDays = zig ? limitDays : 1;
  const reach = [dailyLimits(levelFrom, levelExtra, mostDays, range.highest).min, dailyLimits(savedGoal, levelExtra, mostDays, range.highest).max, savedGoal.calories, base.calories, draft.goal?.typed ?? base.calories];
  const levelEnds = { min: Math.min(...reach), max: Math.max(...reach) };
  const setDaily = (kcal: number) => {
    const inside = kcal >= levelEnds.min && kcal <= levelEnds.max;
    edit({ ...draft, goal: inside ? goalAt(draft.goal, savedGoal, kcal) : goalTyped(draft.goal, savedGoal, 'calories', String(kcal)) });
  };
  const toggleShown = (i: number) => {
    if (draft.highDaysFrom === 'weekdays') toggleDay(i + 1);
    else edit({ ...draft, manualHighDates: toggleManualDate(draft.manualHighDates, addDays(shownMonday, i), shownMonday, week.today, high) });
  };
  const chip = (i: number): ChipState => {
    const name = DAYS_FULL[i]!;
    const on = high.includes(i + 1);
    const date = addDays(shownMonday, i);
    if (draft.highDaysFrom === 'manual') {
      const past = date < week.today;
      return { pressed: on, disabled: past, label: `${name} ${Number(date.slice(8))}, ${on ? 'higher' : 'not picked'}${past ? ', already past' : ''}` };
    }
    return { pressed: on, disabled: false, label: `${name}, ${on ? 'higher' : 'lower'} day` };
  };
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
              <button type="button" role="radio" aria-checked={on} className={styles.segBtn} onClick={() => edit({ ...draft, pattern: m.key, goal: settleGoal(draft.goal, savedGoal) })}>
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
          <div className={cx(styles.panel, styles.goalPanel)} data-daily-calories>
            <div className={styles.panelHead}>
              <h3 className={styles.sub}>Daily calories</h3>
              <ButtonLink href={`/calculators/macros?client=${clientId}`} variant="secondary" size="compact" phSafe>
                Open calculator
              </ButtonLink>
            </div>
            <p className={cx(styles.numbers, styles.goalNumbers)} data-room={tr ? undefined : `${groupNumber(savedGoal.calories)}\u00a0\u00a0${goalLine(goalAtKcal(levelFrom, levelEnds.max))}`}>
              <span>
                {base.calories === savedGoal.calories ? null : <s>{groupNumber(savedGoal.calories)}</s>}
                {goalLine(base)}
              </span>
            </p>
            {tr ? null : (
              <p className={styles.goalNote}>
                {linear ? 'Every day uses the daily calories. Pick Zigzag or Training / rest to vary the week.' : 'The average for a day. Higher days get more, lower days get less.'}
              </p>
            )}
            <p className={styles.goalNote}>
              {range.highest === null
                ? `Recommended lowest for ${firstName || 'this client'}: ${kcalText(range.lowest)}`
                : `Recommended range for ${firstName || 'this client'}: ${groupNumber(range.lowest)} to ${kcalText(range.highest)}`}
            </p>
          </div>

          {!tr ? (
            <LevelCard
              linear={linear}
              base={base}
              saved={savedGoal}
              dailyEnds={levelEnds}
              onDaily={setDaily}
              firstName={firstName}
              range={range}
              extra={levelExtra}
              ratio={ratio}
              highDays={linear ? NO_DAYS : high}
              higherCount={higherCount}
              limitDays={limitDays}
              group={choice}
              onGroup={pickChoice}
              onExtra={setExtra}
              onDay={linear || draft.highDaysFrom === 'scheduled' ? null : toggleShown}
              chips={chip}
              chipsLabel={draft.highDaysFrom === 'manual' ? 'Higher days in the chosen week' : 'Higher days'}
              tag={draft.highDaysFrom === 'weekdays' ? `${normalizeHighDays(draft.highDays).length} picked · 1 to 3` : null}
              editing={editing || extraBad || goalBad}
              onEditing={setEditing}
              modes={linear ? null : (
                <>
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
                  </div>
                ) : null}
                  {fieldErrors.highDays ? <ErrorText code="week_plan_invalid">{fieldErrors.highDays}</ErrorText> : null}
                  {fieldErrors.manualDates ? <ErrorText code="week_plan_invalid">{fieldErrors.manualDates}</ErrorText> : null}
                </>
              )}
              error={fieldErrors.extra ? <ErrorText code="week_plan_invalid">{fieldErrors.extra}</ErrorText> : null}
              grams={
                <>
                  {choice === 'daily' ? goalGrid : null}
                  {choice === 'daily' && !extraBad ? null : (
                    <>
                      {grid('extra')}
                      <p className={styles.note}>Each macro 0 to 300 g. Lower days take back what is added, so the week stays the same.</p>
                    </>
                  )}
                </>
              }
            />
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
            <div className={styles.errBox} data-plan-error>
              {issues.map((t) => (
                <ErrorText key={t} code="week_plan_invalid">
                  {t}
                </ErrorText>
              ))}
            </div>
          ) : null}

          {tr && preview && preview.belowFloor.length > 0 ? (
            <p className={styles.underBox} role="status" data-under-minimum>
              <Icon name="alert" />
              <span>
                A day is <b>{groupNumber(floor - Math.min(...preview.days.map((d) => d.calories)))} kcal under</b> {firstName ? `${firstName}’s` : 'the'} recommended lowest of {groupNumber(floor)}. You can still save it.
              </span>
            </p>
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
            <Button variant="secondary" disabled={!dirty || pending} onClick={() => { edit(initial); setRatio(levelRatio(typedExtra(initial.extra))); }} phSafe>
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
          {error && goalInSave && !BOTH_IN_MESSAGE.includes(error.code) ? <p className={styles.note}>The daily calories and the weekly plan are both as they were.</p> : null}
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
          {preview.total === preview.baseWeek ? '= 7 x the daily calories' : `${preview.total > preview.baseWeek ? '+' : '−'}${groupNumber(Math.abs(preview.total - preview.baseWeek))} kcal against 7 x the daily calories`}
        </span>
      </div>
      <p className={styles.note} data-floor-note>
        Recommended lowest {groupNumber(floor)} kcal a day: {under === 0 ? <span className={styles.ok}>met on all 7 days</span> : <span className={styles.below}>{under} {under === 1 ? 'day' : 'days'} under it</span>}
      </p>
    </>
  );
}
