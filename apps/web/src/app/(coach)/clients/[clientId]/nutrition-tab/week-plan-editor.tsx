'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  WEEK_PATTERN_LABELS,
  ZIGZAG_MAX_HIGH_DAYS,
  checkWeekDays,
  giveBackEvenly,
  groupNumber,
  kcalOfMacros,
  normalizeHighDays,
  reshareUntyped,
  setDayTarget,
  validateWeekPlan,
  type DayKind,
  type DayMacros,
  type IsoDate,
  type NutritionGoal,
  type WeekPattern,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ButtonLink, Card, ErrorText, PageHeader, TextAreaField, type AdaptiveDialogHandle, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { MoreMenu } from '@/components/more-menu';
import formStyles from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import { useAfterAction } from '@/lib/page-refresh';
import {
  MACROS,
  MACRO_LABEL,
  applyFix,
  dayEditBlockedLine,
  dayKcal,
  dayName,
  draftFromRow,
  draftToPlan,
  fixChoices,
  floorFor,
  macroPercents,
  newDraft,
  parseGrams,
  planIssueLines,
  previewOf,
  type Draft,
  type DraftErrors,
  type FixChoice,
  type Macro,
  type WeekPlanRow,
} from '@/lib/week-plan-editor';
import { planInEffect } from '@/lib/nutrition';
import { DayTile, Icon, KindChip, type IconName } from './week-plan-parts';
import { saveWeekPlan, saveWeekPlanDays } from './week-plan-actions';
import { saveAutomation } from '../../../automations/actions';
import type { Reminder } from '@/lib/reminder-setting';
import styles from './week-plan.module.css';

const MODES: { key: WeekPattern; icon: IconName; text: string }[] = [
  { key: 'linear', icon: 'bars', text: 'Linear: the same calories and macros every day of the week. Tap a day to set its own calories.' },
  { key: 'zigzag', icon: 'zigzag', text: 'Zigzag: calories and macros alternate between higher and lower days. The weekly total stays the same.' },
  { key: 'training_rest', icon: 'dumbbell', text: 'Training / rest: days with a scheduled workout get their own targets and rest days get theirs. The weekly total follows the calendar.' },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const kcalText = (n: number) => `${groupNumber(Math.round(n))} kcal`;
const g1 = (n: number) => String(Math.round(n * 10) / 10);

type Fixed = { line: string; changes: string[]; prev: Draft };
type Fields = { kcal: string; protein: string; carbs: string; fat: string };
const fieldsOf = (d: DayMacros): Fields => ({ kcal: String(Math.round(d.calories)), protein: g1(d.protein), carbs: g1(d.carbs), fat: g1(d.fat) });
type Sheet = { index: number; base: DayMacros[] };

/**
 * Client profile > Nutrition > Weekly plan, as redrawn (boards W1-W4, MJ's picture): three cards (Weekly Nutrition
 * Distribution, Client Communication, Weekly Preview) and a full-width Save Plan. A tile opens the day sheet; a typed
 * day keeps the week total fixed (the other six days share the difference, live on the tiles) and is blocked when a day
 * would fall under the floor. The daily goal is the client's (N1); this only sets how the week moves around it.
 */
export function WeekPlanEditor({
  clientId,
  firstName,
  base,
  minCalories,
  plans,
  week,
  reminder,
  wordingSlot,
}: {
  clientId: string;
  firstName: string;
  base: NutritionGoal;
  minCalories: number | null;
  plans: WeekPlanRow[];
  week: { today: IsoDate; monday: IsoDate; workouts: { date: IsoDate; name: string }[] };
  reminder: Reminder;
  /** The Message wording editor, opened by its row in Client Communication. */
  wordingSlot?: ReactNode;
}) {
  const after = useAfterAction();
  const floor = floorFor(minCalories);
  const current = planInEffect(plans, week.today);
  const initial = useMemo<Draft>(() => (current ? draftFromRow(current, base) : { ...newDraft(base), pattern: 'linear' }), [current, base]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [openInfo, setOpenInfo] = useState(false);
  const [wordingOpen, setWordingOpen] = useState(false);
  const [fixed, setFixed] = useState<Fixed | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [fields, setFields] = useState<Fields>({ kcal: '', protein: '', carbs: '', fat: '' });
  const [blocked, setBlocked] = useState<string | null>(null);
  const [flipNote, setFlipNote] = useState<string | null>(null);
  /** The days (0 = Monday) the coach typed; the Higher / Lower flip and Reset keep them. null = work it out from the saved plan. */
  const [confirmFlip, setConfirmFlip] = useState<{ index: number; higher: boolean } | null>(null);
  const [typed, setTyped] = useState<number[] | null>(null);
  /** While an edit is blocked the tiles still show what it would do (days under the floor in red); the draft is untouched. */
  const [tentative, setTentative] = useState<number[] | null>(null);
  const handle = useRef<AdaptiveDialogHandle>(null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const parsed = useMemo(() => draftToPlan(draft, base, week.today), [draft, base, week.today]);
  const fieldErrors: DraftErrors = parsed.ok ? {} : parsed.errors;
  const perDay = draft.days !== null;
  const validation = useMemo(() => (parsed.ok && !perDay ? validateWeekPlan(base, parsed.plan, floor) : null), [parsed, perDay, base, floor]);
  const issues = validation ? planIssueLines(validation.errors) : [];
  const fixes = useMemo(() => (validation && parsed.ok ? fixChoices(draft, base, validation.errors) : []), [validation, parsed, draft, base]);
  const trainingDates = useMemo(() => new Set(week.workouts.map((w) => w.date)), [week.workouts]);
  const preview = useMemo(() => (parsed.ok ? previewOf(base, parsed.plan, week.monday, trainingDates, floor) : null), [parsed, base, week.monday, trainingDates, floor]);

  const zig = draft.pattern === 'zigzag';
  const tr = draft.pattern === 'training_rest';
  /** What the pattern alone makes of the week (whole kcal). */
  const planDays = useMemo<DayMacros[] | null>(
    () => (preview ? preview.days.map((d) => ({ calories: Math.round(d.calories), protein: d.protein, carbs: d.carbs, fat: d.fat })) : null),
    [preview],
  );
  const shownDays = draft.days ?? planDays;
  const kinds: DayKind[] = useMemo(
    () => (preview ? preview.days.map((d, i) => (perDay ? (draft.highDays.includes(i + 1) ? 'higher' : 'lower') : d.kind)) : []),
    [preview, perDay, draft.highDays],
  );
  const rows = shownDays
    ? shownDays.map((d, i) => {
        const w = preview?.days[i];
        return { label: DAYS[i] ?? '', date: w?.date, kind: kinds[i] ?? 'standard', d, below: d.calories < floor };
      })
    : [];
  const tiles = rows.map((r, i) => {
    const calories = tentative?.[i] ?? r.d.calories;
    return {
      label: r.label,
      kind: r.kind,
      calories,
      below: calories < floor,
      floor,
      ...(tr ? { sub: week.workouts.find((x) => x.date === r.date)?.name ?? 'No workout' } : {}),
    };
  });
  const higherCount = kinds.filter((k) => k === 'higher').length;
  const total = rows.reduce((a, r) => a + r.d.calories, 0);
  const underFloor = rows.filter((r) => r.below).length;

  const reason = !parsed.ok && !perDay ? 'Fix the highlighted numbers first.' : issues.length > 0 ? 'Fix the floor error first.' : !dirty ? 'No changes to save.' : undefined;

  function edit(next: Draft) {
    setDraft(next);
    setSaved(false);
    setError(null);
    setFixed(null);
  }
  const setExtra = (m: Macro, v: string) => edit({ ...draft, days: null, extra: { ...draft.extra, [m]: v } });
  const setGroup = (group: 'training' | 'rest', m: Macro, v: string) => edit({ ...draft, [group]: { ...draft[group], [m]: v } });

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

  function discard() {
    setDraft(initial);
    setTyped(null);
    setSheet(null);
    setFixed(null);
    setError(null);
    setSaved(false);
  }
  /** The days the coach typed: tracked while editing; for a saved per-day plan, the days that differ from what the pattern gives. */
  function typedNow(): number[] {
    if (typed) return typed;
    if (!draft.days || !planDays) return [];
    return draft.days.flatMap((d, i) => (Math.abs(d.calories - (planDays[i]?.calories ?? 0)) > 0.5 ? [i] : []));
  }
  /** After the pattern changed (a flip, a reset): the typed days stay, the others share the difference to the week total. */
  function reshare(pattern: DayMacros[], keep: number[]): DayMacros[] | null {
    if (keep.length === 0) return null;
    const cur = draft.days ?? pattern;
    const r = reshareUntyped(pattern, new Map(keep.map((i) => [i, cur[i]!])), base.calories * 7, floor);
    return r.ok ? r.days : null;
  }

  // ---- the day sheet ----
  function openSheet(index: number) {
    if (!shownDays || !planDays) return;
    const day = shownDays[index];
    if (!day) return;
    setSheet({ index, base: shownDays });
    setFlipNote(null);
    setConfirmFlip(null);
    setFields(fieldsOf(day));
    setBlocked(null);
    setTentative(null);
  }
  function closeSheet() {
    setSheet(null);
    setBlocked(null);
    setTentative(null);
  }
  function applyChange(s: Sheet, change: Partial<DayMacros>, typed: 'kcal' | 'macro') {
    const r = setDayTarget(s.base, s.index, change, floor);
    if (!r.ok) {
      const day = s.base[s.index]!;
      const kcal = change.calories ?? kcalOfMacros({ protein: change.protein ?? day.protein, carbs: change.carbs ?? day.carbs, fat: change.fat ?? day.fat });
      setBlocked(dayEditBlockedLine(r, s.index));
      setTentative(giveBackEvenly(s.base.map((d) => d.calories), s.index, kcal));
      return;
    }
    setBlocked(null);
    setTentative(null);
    setTyped([...new Set([...typedNow(), s.index])]);
    edit({ ...draft, days: r.days });
    const day = r.days[s.index]!;
    setFields((f) => (typed === 'kcal' ? { ...f, protein: g1(day.protein), carbs: g1(day.carbs), fat: g1(day.fat) } : { ...f, kcal: String(Math.round(day.calories)) }));
  }
  function typeKcal(text: string, commit: boolean) {
    if (!sheet) return;
    setFields((f) => ({ ...f, kcal: text }));
    const t = text.trim();
    // Digits are applied as soon as they could be a real day (4 digits), or when the field is left.
    if (!/^\d{1,5}$/.test(t) || (!commit && t.length < 4)) return;
    applyChange(sheet, { calories: Number(t) }, 'kcal');
  }
  function typeMacro(m: Macro, text: string) {
    if (!sheet) return;
    const next = { ...fields, [m]: text };
    setFields(next);
    const [protein, carbs, fat] = [parseGrams(next.protein), parseGrams(next.carbs), parseGrams(next.fat)];
    if (protein === null || carbs === null || fat === null) return;
    applyChange(sheet, { protein, carbs, fat }, 'macro');
  }
  function resetDay() {
    if (!sheet || !planDays) return;
    const keep = typedNow().filter((i) => i !== sheet.index);
    const days = reshare(planDays, keep);
    setTyped(keep);
    edit({ ...draft, days });
    const shown = days ?? planDays;
    setSheet({ index: sheet.index, base: shown });
    if (shown[sheet.index]) setFields(fieldsOf(shown[sheet.index]!));
    setBlocked(null);
    setTentative(null);
  }
  /** Higher / Lower moves the day between the higher days. Days the coach typed stay; only the others are re-shared. */
  function setHigher(index: number, higher: boolean, confirmed = false) {
    const nowHigh = kinds.flatMap((k, i) => (k === 'higher' ? [i + 1] : []));
    const set = new Set(nowHigh);
    if (higher) set.add(index + 1);
    else set.delete(index + 1);
    if (set.size > ZIGZAG_MAX_HIGH_DAYS) {
      setFlipNote(`Up to ${ZIGZAG_MAX_HIGH_DAYS} higher days.`);
      return;
    }
    setFlipNote(null);
    setConfirmFlip(null);
    const keep = typedNow().filter((i) => i !== index);
    const next = { ...draft, highDaysFrom: 'weekdays' as const, manualHighDates: [], highDays: normalizeHighDays([...set]), days: null };
    const nextParsed = draftToPlan(next, base);
    const p = nextParsed.ok ? previewOf(base, nextParsed.plan, week.monday, trainingDates, floor) : null;
    const pattern = p?.days.map((d) => ({ calories: Math.round(d.calories), protein: d.protein, carbs: d.carbs, fat: d.fat }));
    const days = pattern ? reshare(pattern, keep) : null;
    // The typed days leave no room for the others: only with a yes do they go back to the pattern.
    if (!days && keep.length > 0 && !confirmed) {
      setConfirmFlip({ index, higher });
      return;
    }
    setTyped(days ? keep : []);
    edit({ ...next, days });
    const shown = days ?? pattern;
    if (shown && shown[index]) {
      setSheet({ index, base: shown });
      setFields(fieldsOf(shown[index]));
    }
    setBlocked(null);
    setTentative(null);
  }

  async function save() {
    if (reason || (!parsed.ok && !perDay)) return;
    setPending(true);
    setError(null);
    try {
      let r;
      if (draft.days) {
        const ok = checkWeekDays(draft.days.map((d) => d.calories), base.calories, floor);
        if (!ok.ok) {
          setError({ code: ok.code === 'below_floor' ? 'week_plan_below_floor' : 'week_plan_invalid' });
          return;
        }
        r = await saveWeekPlanDays({ clientId, effectiveFrom: week.today, days: draft.days, hintsOn: draft.hintsOn, positiveOn: draft.positiveOn, note: draft.note });
      } else if (parsed.ok) {
        r = await saveWeekPlan({ clientId, effectiveFrom: week.today, plan: parsed.plan, hintsOn: draft.hintsOn, positiveOn: draft.positiveOn, note: draft.note });
      } else return;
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

  const pct = macroPercents(base);
  const sheetDay = sheet ? (draft.days ?? planDays)?.[sheet.index] : undefined;
  const planDay = sheet && planDays ? planDays[sheet.index] : undefined;
  const diff = sheetDay && planDay ? Math.round(sheetDay.calories - planDay.calories) : 0;
  const share = Math.round(Math.abs(diff) / 6);
  const sheetKind = sheet ? kinds[sheet.index] : undefined;
  const meta = tr ? `${kinds.filter((k) => k === 'training').length} training · ${kinds.filter((k) => k === 'rest').length} rest` : zig ? `${higherCount} higher · ${7 - higherCount} lower` : 'Every day the same';

  return (
    <div className={styles.plan} id="week-plan" data-week-plan>
      <PageHeader
        titleAs="p"
        title="Weekly Plan"
        subtitle="Configure the weekly nutrition distribution and client messages."
        back={{ href: `/clients/${clientId}/nutrition`, label: 'Nutrition' }}
        more={
          <MoreMenu
            label="More for the weekly plan"
            items={[
              { label: 'Discard changes', onSelect: discard },
              ...(plans.length > 0 ? [{ label: 'Plan history', onSelect: () => document.getElementById('plan-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }] : []),
            ]}
          />
        }
      />
      {/* Card 1: Weekly Nutrition Distribution */}
      <Card className={styles.card}>
        <div className={styles.cardHead}>
          <Icon name="bars" />
          <h2>Weekly Nutrition Distribution</h2>
          {current ? <span className={styles.activeTag}>Active</span> : null}
        </div>

        <div className={styles.tabs} role="radiogroup" aria-label="Pattern">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={draft.pattern === m.key}
              onClick={() => {
                setTyped([]);
                edit({ ...draft, pattern: m.key, days: null });
              }}
            >
              <Icon name={m.icon} />
              {WEEK_PATTERN_LABELS[m.key]}
            </button>
          ))}
        </div>

        <div className={styles.avg}>
          <div className={styles.avgKcal}>
            <span className={styles.avgLabel}>Daily average target</span>
            <b className={styles.avgBig}>{kcalText(base.calories)}</b>
          </div>
          <div className={styles.avgMacros}>
            <b>
              P {groupNumber(base.protein)} g<span>({pct.protein}%)</span>
            </b>
            <b>
              C {groupNumber(base.carbs)} g<span>({pct.carbs}%)</span>
            </b>
            <b>
              F {groupNumber(base.fat)} g<span>({pct.fat}%)</span>
            </b>
          </div>
          <ButtonLink href={`/calculators/macros?client=${clientId}`} variant="secondary" size="compact" className={styles.avgBtn} phSafe>
            <Icon name="refresh" className={styles.inlineIcon} />
            Recalculate
          </ButtonLink>
        </div>
        <p className={styles.note}>
          Lowest any day can be for {firstName || 'this client'}: {kcalText(floor)}.
        </p>

        {tr ? (
          <>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h3 className={styles.sub}>
                  <KindChip kind="training" />
                </h3>
                <span className={styles.note}>= {kcalText(kcalOfText(base, draft.training))}</span>
              </div>
              <MacroGrid group="training" draft={draft} errors={fieldErrors} onChange={setGroup} />
            </div>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h3 className={styles.sub}>
                  <KindChip kind="rest" />
                </h3>
                <span className={styles.note}>= {kcalText(kcalOfText(base, draft.rest))}</span>
              </div>
              <MacroGrid group="rest" draft={draft} errors={fieldErrors} onChange={setGroup} />
              <p className={styles.note}>
                Training day means any workout is scheduled that day, cardio included. It does not need to be logged. Calories are 4 / 4 / 9 per gram of protein / carbs / fat.
              </p>
            </div>
          </>
        ) : null}

        <div className={styles.distHead}>
          <h3>Weekly Distribution</h3>
          <span className={styles.distMeta}>
            {meta}
            <button type="button" className={styles.infoBtn} aria-expanded={openInfo} aria-label={`About ${WEEK_PATTERN_LABELS[draft.pattern]}`} onClick={() => setOpenInfo(!openInfo)}>
              i
            </button>
          </span>
        </div>
        {openInfo ? (
          <p className={styles.infoCard} role="note">
            {MODES.find((m) => m.key === draft.pattern)?.text}
          </p>
        ) : null}
        {preview ? (
          <>
            <div className={styles.days} data-week-preview>
              {tiles.map((t, i) => (
                <DayTile key={t.label} d={t} onOpen={tr ? undefined : () => openSheet(i)} />
              ))}
            </div>
            {!tr ? <p className={styles.note}>Tap a day to change its calories.</p> : null}
          </>
        ) : (
          <p className={styles.plain}>Fix the highlighted numbers to see the week.</p>
        )}
        {fieldErrors.highDays ? <ErrorText code="week_plan_invalid">{fieldErrors.highDays}</ErrorText> : null}

        {zig ? (
          <div className={styles.alloc}>
            <div className={styles.allocText}>
              <b>Higher-Day Allocation</b>
              <span className={styles.note}>Additional macros on higher days.</span>
            </div>
            <div className={styles.allocGrid}>
              {MACROS.map((m) => (
                <label key={m} className={cx(styles.allocBox, fieldErrors[m] && styles.allocBad)}>
                  {MACRO_LABEL[m]}
                  <b>
                    +
                    <input
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={`${MACRO_LABEL[m]} extra on higher days (g)`}
                      value={draft.extra[m]}
                      onChange={(e) => setExtra(m, e.target.value)}
                    />
                    g
                  </b>
                </label>
              ))}
            </div>
            {fieldErrors.extra ? <ErrorText code="week_plan_invalid">{fieldErrors.extra}</ErrorText> : null}
            {MACROS.map((m) => (fieldErrors[m] ? <ErrorText key={m} code="week_plan_invalid">{fieldErrors[m]}</ErrorText> : null))}
          </div>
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
      </Card>

      {/* Card 2: Client Communication */}
      <Card className={styles.card}>
        <div className={styles.cardHead}>
          <Icon name="chat" />
          <h2>Client Communication</h2>
        </div>
        <div className={styles.rows}>
          <SwitchRow icon="bars" label="Weekly hints" on={draft.hintsOn} onChange={(v) => edit({ ...draft, hintsOn: v })} text="Rest-of-week guidance for your client." />
          <SwitchRow icon="check" label="Positive reinforcement" on={draft.positiveOn} onChange={(v) => edit({ ...draft, positiveOn: v })} text="Send short praise when targets are met." />
          {wordingSlot ? (
            <button type="button" className={cx(styles.row, styles.rowBtn)} aria-expanded={wordingOpen} onClick={() => setWordingOpen(!wordingOpen)}>
              <Icon name="pencil" />
              <span className={styles.rowText}>
                <b className={styles.rowTitle}>Message wording</b>
                <span className={styles.note}>Edit the exact words used in automated messages.</span>
              </span>
              <Icon name="chevron" className={styles.inlineIcon} />
            </button>
          ) : null}
          {wordingOpen ? <div className={styles.nestedPanel}>{wordingSlot}</div> : null}
          <div className={cx(styles.row, styles.rowNote)}>
            <Icon name="note" />
            <div>
              <TextAreaField label="Personal note (optional)" rows={1} maxLength={280} placeholder="Add an optional message to your client..." value={draft.note} onChange={(e) => edit({ ...draft, note: e.target.value })} hint={`${draft.note.length} / 280`} />
            </div>
          </div>
          {zig ? <ReminderSwitches clientId={clientId} firstName={firstName} initial={reminder} variant="row" /> : null}
        </div>
      </Card>

      {/* Card 3: Weekly Preview */}
      <Card className={styles.card}>
        <div className={styles.cardHead}>
          <Icon name="calendar" />
          <h2>Weekly Preview</h2>
          {preview ? (
            <span className={styles.activeTag}>
              <Icon name="check" className={styles.inlineIcon} /> 7 days planned
            </span>
          ) : null}
        </div>
        {preview ? (
          <>
            <div className={styles.stats}>
              <div className={styles.stat}>
                <Icon name="flame" />
                <div>
                  <span className={styles.avgLabel}>Weekly calories</span>
                  <b>{kcalText(total)}</b>
                </div>
              </div>
              <div className={styles.stat}>
                <Icon name="layers" />
                <div>
                  <span className={styles.avgLabel}>Daily average</span>
                  <b>{kcalText(total / 7)}</b>
                </div>
              </div>
            </div>
            <PreviewTable tr={tr} rows={rows} />
            <div className={styles.floorRow} data-floor-note>
              <Icon name="shield" />
              <div className={styles.floorText}>
                <b>Minimum calorie floor</b>
                <span className={styles.note}>
                  {groupNumber(floor)} kcal/day · {underFloor === 0 ? 'Met on all 7 days' : `Not met on ${underFloor} ${underFloor === 1 ? 'day' : 'days'}`}
                </span>
              </div>
              <span className={cx(styles.metTag, underFloor > 0 && styles.notMet)}>
                {underFloor === 0 ? <Icon name="check" className={styles.inlineIcon} /> : <Icon name="alert" className={styles.inlineIcon} />}
                {underFloor === 0 ? 'Met' : 'Not met'}
              </span>
            </div>
          </>
        ) : (
          <p className={styles.plain}>Fix the highlighted numbers to see the week.</p>
        )}
      </Card>

      <div className={styles.saveBar}>
        <Button variant="primary" pending={pending} disabled={Boolean(reason)} disabledReason={reason} onClick={() => void save()} phSafe>
          Save Plan
        </Button>
        <span className={styles.note}>Applies from today. Days already past keep the plan they had.</span>
        {saved ? (
          <span className={styles.saved} role="status">
            <Icon name="check" className={styles.inlineIcon} />
            Saved. {firstName || 'The client'} is told about the new plan.
          </span>
        ) : null}
        {error ? <ErrorText code={error.code} /> : null}
      </div>

      {sheet && sheetDay && planDay ? (
        <AdaptiveDialog
          ref={handle}
          historyId={`week-day-${sheet.index}`}
          titleSafe
          title={dayName(sheet.index)}
          onClose={closeSheet}
          footer={
            <>
              <span className={styles.note}>Nothing is saved to the client until Save Plan.</span>
              <Button variant="primary" disabled={Boolean(blocked)} onClick={() => void handle.current?.close()} phSafe>
                Done
              </Button>
            </>
          }
        >
          <div className={styles.sheet} data-day-sheet>
            <div className={styles.sheetTop}>
              <span className={styles.note}>Reset to plan puts back {groupNumber(planDay.calories)}.</span>
              <button type="button" className={styles.sheetReset} onClick={resetDay}>
                Reset to plan
              </button>
            </div>
            {zig ? (
              <div className={styles.flip} role="radiogroup" aria-label="Higher or lower day">
                <button type="button" role="radio" aria-checked={sheetKind === 'higher'} onClick={() => setHigher(sheet.index, true)}>
                  <Icon name="up" /> Higher
                </button>
                <button type="button" role="radio" aria-checked={sheetKind !== 'higher'} onClick={() => setHigher(sheet.index, false)}>
                  <Icon name="down" /> Lower
                </button>
              </div>
            ) : null}
            {flipNote ? <ErrorText code="week_plan_invalid">{flipNote}</ErrorText> : null}
            {confirmFlip ? (
              <div className={styles.note} data-confirm-flip>
                <p>This clears the calories you typed for other days. Continue?</p>
                <div className={styles.noticeBtns}>
                  <Button variant="secondary" size="compact" onClick={() => setConfirmFlip(null)} phSafe>
                    Keep them
                  </Button>
                  <Button variant="primary" size="compact" onClick={() => setHigher(confirmFlip.index, confirmFlip.higher, true)} phSafe>
                    Continue
                  </Button>
                </div>
              </div>
            ) : null}
            <label>
              <span className={styles.rowTitle}>Calories</span>
              <input
                className={styles.bigKcal}
                inputMode="numeric"
                autoComplete="off"
                aria-label="Calories (kcal)"
                aria-invalid={blocked ? 'true' : 'false'}
                value={fields.kcal}
                onChange={(e) => typeKcal(e.target.value, false)}
                onBlur={(e) => typeKcal(e.target.value, true)}
              />
            </label>
            {blocked ? (
              <ErrorText code="week_plan_below_floor">{blocked}</ErrorText>
            ) : null}
            <p className={styles.note}>Protein, carbs and fat follow the calories. Change any of them; calories follow.</p>
            <div className={styles.cols3}>
              {MACROS.map((m) => (
                <label key={m} className={styles.allocBox}>
                  {MACRO_LABEL[m]} g
                  <b>
                    <input inputMode="decimal" autoComplete="off" aria-label={`${MACRO_LABEL[m]} (g)`} value={fields[m]} onChange={(e) => typeMacro(m, e.target.value)} />
                  </b>
                </label>
              ))}
            </div>
            <div className={styles.sheetTotal}>
              <span>
                Week total <b>{kcalText(total)}</b> {blocked ? '(held)' : '(unchanged)'}
              </span>
              {!blocked && diff > 0 ? <span>The extra {groupNumber(diff)} kcal comes evenly off the other six days (about {groupNumber(share)} each).</span> : null}
              {!blocked && diff < 0 ? <span>The {groupNumber(-diff)} kcal you took off goes evenly onto the other six days (about {groupNumber(share)} each).</span> : null}
              {blocked ? <span>The week total never moves on its own. Done and Save Plan stay off until no day is under the floor.</span> : null}
            </div>
          </div>
        </AdaptiveDialog>
      ) : null}
    </div>
  );
}

const kcalOfText = (base: NutritionGoal, g: Record<Macro, string>) =>
  dayKcal(base, { protein: Number(g.protein) || 0, carbs: Number(g.carbs) || 0, fat: Number(g.fat) || 0 });

function MacroGrid({ group, draft, errors, onChange }: { group: 'training' | 'rest'; draft: Draft; errors: DraftErrors; onChange: (g: 'training' | 'rest', m: Macro, v: string) => void }) {
  return (
    <div className={styles.cols3}>
      {MACROS.map((m) => {
        const key = `${group}_${m}` as keyof DraftErrors;
        return (
          <label key={m} className={cx(styles.allocBox, errors[key] && styles.allocBad)}>
            {MACRO_LABEL[m]} (g)
            <b>
              <input inputMode="decimal" autoComplete="off" aria-label={`${MACRO_LABEL[m]} (g), ${group} day`} value={draft[group][m]} onChange={(e) => onChange(group, m, e.target.value)} />
            </b>
            {errors[key] ? <ErrorText code="week_plan_invalid">{errors[key]}</ErrorText> : null}
          </label>
        );
      })}
    </div>
  );
}

/**
 * "Next-morning reminder" (energy loop E7): the existing A1 follow-up for a planned workout not logged yesterday
 * (save_automation_setting 'missed_session', this client only). Off by default; saves at once, apart from Save Plan.
 * The client's text is the existing one.
 */
export function ReminderSwitches({ clientId, firstName, initial, variant = 'panel' }: { clientId: string; firstName: string; initial: Reminder; variant?: 'panel' | 'row' }) {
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
  const main = 'Also remind the client the next morning';
  const body = (
    <>
      {variant === 'row' ? (
        <SwitchRow icon="bell" label="Next-morning reminder" ariaLabel={main} on={state.enabled} disabled={pending} onChange={(v) => void save({ ...state, enabled: v })} text="Send a follow-up reminder the next morning." />
      ) : (
        <Switch label={main} on={state.enabled} disabled={pending} onChange={(v) => void save({ ...state, enabled: v })} text="Off by default. If a planned workout is not logged, the client sees a card the next morning offering to move it." />
      )}
      {state.enabled ? (
        variant === 'row' ? (
          <SwitchRow icon="bell" label="Send as a push" on={state.push} disabled={pending} onChange={(v) => void save({ ...state, push: v })} text="Also sends a notification, within the client's own notification settings." />
        ) : (
          <Switch label="Send as a push" on={state.push} disabled={pending} onChange={(v) => void save({ ...state, push: v })} text="Also sends a notification, within the client's own notification settings." />
        )
      ) : null}
      {error ? <ErrorText code={error.code} /> : null}
    </>
  );
  if (variant === 'row') return <div data-reminder>{body}</div>;
  return (
    <div className={styles.panel} data-reminder>
      <h3 className={styles.sub}>Reminder for {firstName || 'the client'}</h3>
      {body}
    </div>
  );
}

function Switch({ label, on, onChange, text, disabled = false, ariaLabel }: { label: string; on: boolean; onChange: (v: boolean) => void; text: string; disabled?: boolean; ariaLabel?: string }) {
  return (
    <div className={formStyles.switchRow}>
      <span className={formStyles.switchText}>
        <span className={formStyles.switchLabel}>{label}</span>
        <span className={styles.note}>{text}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={ariaLabel ?? label} disabled={disabled} className={formStyles.switch} onClick={() => onChange(!on)}>
        <span className={formStyles.srOnly}>{on ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}

/** A Client Communication row: icon, title and one line, the switch on the right. */
function SwitchRow({ icon, ...rest }: { icon: IconName; label: string; on: boolean; onChange: (v: boolean) => void; text: string; disabled?: boolean; ariaLabel?: string }) {
  return (
    <div className={styles.row}>
      <Icon name={icon} />
      <div className={styles.rowText}>
        <Switch {...rest} />
      </div>
    </div>
  );
}

type PreviewRow = { label: string; kind: DayKind; d: DayMacros; below: boolean };

function PreviewTable({ tr, rows }: { tr: boolean; rows: PreviewRow[] }) {
  const kinds = [...new Set(rows.map((r) => r.kind))];
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{tr ? 'Kind' : 'Day'}</th>
            {tr ? <th scope="col" className={styles.r}>Days</th> : <th scope="col"><span className={styles.srOnly}>Kind</span></th>}
            <th scope="col" className={styles.r}>kcal</th>
            <th scope="col" className={styles.r}>P (g)</th>
            <th scope="col" className={styles.r}>C (g)</th>
            <th scope="col" className={styles.r}>F (g)</th>
          </tr>
        </thead>
        <tbody>
          {tr
            ? kinds.map((k) => {
                const sample = rows.find((r) => r.kind === k)!;
                return (
                  <tr key={k}>
                    <td><KindChip kind={k} /></td>
                    <td className={styles.r}>{rows.filter((r) => r.kind === k).length}</td>
                    <td className={styles.r}>{groupNumber(sample.d.calories)}</td>
                    <td className={styles.r}>{g1(sample.d.protein)}</td>
                    <td className={styles.r}>{g1(sample.d.carbs)}</td>
                    <td className={styles.r}>{g1(sample.d.fat)}</td>
                  </tr>
                );
              })
            : rows.map((r) => (
                <tr key={r.label}>
                  <td><b>{r.label}</b></td>
                  <td><KindChip kind={r.kind} /></td>
                  <td className={cx(styles.r, r.below && styles.belowNum)}>
                    {r.below ? <Icon name="alert" className={styles.inlineIcon} /> : null} {groupNumber(r.d.calories)}
                  </td>
                  <td className={styles.r}>{g1(r.d.protein)}</td>
                  <td className={styles.r}>{g1(r.d.carbs)}</td>
                  <td className={styles.r}>{g1(r.d.fat)}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
