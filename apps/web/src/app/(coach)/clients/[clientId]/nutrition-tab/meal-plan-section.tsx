'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { addDays, groupNumber, type ErrorCode, type MealPlanSlot } from '@caltracker/shared';
import { MEAL_PLAN_TEXT } from '@caltracker/shared';
import { AdaptiveDialog, Button, ButtonLink, buttonClassName, Card, ErrorText, type AdaptiveDialogHandle } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { cx } from '@/components/ui/cx';
import { endPlanLastDay, type NewItem } from '@/lib/meal-plan-builder';
import type { ClientMealPlan, PlanMeal } from '@/lib/meal-plan-client';
import { gridCell, weekCounts, weekSummary, type GridMark } from '@/lib/meal-plan-view';
import { useAfterAction } from '@/lib/page-refresh';
import { markNotificationRead } from '@/app/(coach)/notifications/actions';
import { endMealPlan, searchPlanSources, setMealPlanDay } from '@/app/(coach)/nutrition/plans/actions';
import styles from './nutrition.module.css';
import planStyles from './meal-plan.module.css';

const SLOTS: readonly MealPlanSlot[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const longDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const GLYPH: Record<GridMark, string> = {
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  // Replace icon (a meal swapped within the plan) and Shuffle icon (something else was logged), as on the phone.
  swap: 'M14 4a2 2 0 0 1 2-2M16 10a2 2 0 0 1-2-2M20 2a2 2 0 0 1 2 2M22 8a2 2 0 0 1-2 2M3 7l3 3 3-3M6 10V5a3 3 0 0 1 3-3h1M4 14h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
  pencil: 'M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22M18 2l4 4-4 4M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8M18 14l4 4-4 4',
  none: '',
  dash: 'M7 12h10',
};

function Mark({ mark, label }: { mark: GridMark; label: string }) {
  return (
    <span className={cx(planStyles.mark, mark === 'none' && planStyles.markNone, mark === 'dash' && planStyles.markDash)} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} title={label}>
      {mark === 'none' ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="7" strokeDasharray="2.5 3" strokeLinecap="round" /></svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" strokeDasharray={mark === 'dash' ? '3 3' : undefined}>
          <path d={GLYPH[mark]} />
        </svg>
      )}
    </span>
  );
}

/** Client Nutrition tab, N4 (mockup 5): the meal plan card, this week planned vs eaten, and meals swapped within the plan. */
export function MealPlanSection({ clientId, firstName, data, readOnly }: { clientId: string; firstName: string; data: ClientMealPlan; readOnly: boolean }) {
  const after = useAfterAction();
  const markOne = async (id: string) => { await markNotificationRead(id); await after(); };
  const markAll = async () => { for (const s of data.swaps) if (s.unread && s.noteId) await markNotificationRead(s.noteId); await after(); };
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [ending, setEnding] = useState(false);
  const { assignment } = data;
  const name = firstName || 'The client';

  if (!assignment) {
    return (
      <Card className={styles.card} data-testid="meal-plan-card">
        <div className={styles.head}>
          <h2 className={styles.heading}>Meal plan</h2>
          <span className={styles.spacer} />
          {!readOnly ? <ButtonLink href={`/nutrition/plans?assign=${clientId}`} variant="secondary" size="compact" phSafe data-testid="meal-plan-assign">Assign a plan</ButtonLink> : null}
        </div>
        <p className={styles.muted}>{name} has no meal plan. Assign one from your library.</p>
      </Card>
    );
  }

  const summary = weekSummary(data.week);
  const counts = weekCounts(data.week);
  return (
    <>
      <Card className={styles.card} data-testid="meal-plan-card">
        <div className={styles.head}>
          <h2 className={styles.heading}>Meal plan</h2>
          <span className={styles.spacer} />
          {!readOnly ? (
            <>
              <ButtonLink href={`/nutrition/plans/${assignment.planId}`} variant="secondary" size="compact" phSafe data-testid="meal-plan-edit-plan">Edit plan</ButtonLink>
              <Button variant="secondary" size="compact" onClick={() => setEditing(true)} phSafe data-testid="meal-plan-edit-day">Edit a day</Button>
              <MoreMenu
                label="More plan actions"
                trigger={{ text: 'More', className: buttonClassName('quiet', 'compact') }}
                items={[
                  { label: 'Replace plan', onSelect: () => router.push(`/nutrition/plans?assign=${clientId}`) },
                  { label: 'Assign to others', onSelect: () => router.push(`/nutrition/plans/${assignment.planId}?assign=1`) },
                  { label: 'End plan', danger: true, onSelect: () => setEnding(true) },
                ]}
              />
            </>
          ) : null}
        </div>
        <p className={styles.muted} data-testid="meal-plan-name">
          <strong>{assignment.planName}</strong> · {shortDate(assignment.startsOn)} to {shortDate(assignment.endsOn)}
          {assignment.cycleWeeks > 1 ? ` · repeats every ${assignment.cycleWeeks} weeks` : ''}
        </p>
        {!readOnly ? <p className={styles.muted} data-testid="meal-plan-edit-note">Edits reach {name} when you assign the plan again. For one meal, use Edit a day.</p> : null}
      </Card>

      <Card className={styles.card} data-testid="plan-vs-eaten">
        <div className={styles.head}>
          <h2 className={styles.heading}>Planned vs eaten</h2>
          <span className={styles.spacer} />
          <span className={styles.muted} data-testid="plan-summary">{summary.line}</span>
        </div>
        <div className={planStyles.gridWrap}>
          <div className={planStyles.grid} role="table" aria-label="Planned against eaten this week">
            <div role="row" style={{ display: 'contents' }}>
              <span role="columnheader" />
              {data.week.map((d, i) => <span key={d.date} role="columnheader" className={planStyles.head} aria-label={longDay(d.date)}>{WEEKDAY[i]}</span>)}
            </div>
            {SLOTS.map((slot, si) => (
              <div key={slot} role="row" style={{ display: 'contents' }}>
                <span role="rowheader" className={cx(planStyles.slotName, si > 0 && planStyles.divider)}>{slot}</span>
                {data.week.map((d) => {
                  const state = d.slots.find((s) => s.slot === slot)?.state ?? 'free';
                  const g = gridCell(state);
                  const planned = data.names[`${d.date}|${slot}`];
                  return (
                    <span key={d.date} role="cell" className={si > 0 ? planStyles.divider : undefined} data-testid={`pve-${d.date}-${slot}`} data-state={state}>
                      <Mark mark={g.mark} label={`${longDay(d.date)} ${slot.toLowerCase()}: ${g.label}${planned ? `. Planned: ${planned}` : ''}`} />
                    </span>
                  );
                })}
              </div>
            ))}
            <div role="row" style={{ display: 'contents' }}>
              <span role="rowheader" className={cx(planStyles.slotName, planStyles.divider)}>{MEAL_PLAN_TEXT.planned}</span>
              {data.week.map((d) => <span key={d.date} role="cell" className={cx(planStyles.divider, planStyles.totalsRow, planStyles.plannedBand)}>{d.planned ? Math.round(d.planned.kcal) : '–'}</span>)}
            </div>
            <div role="row" style={{ display: 'contents' }}>
              <span role="rowheader" className={planStyles.slotName}>{MEAL_PLAN_TEXT.eaten}</span>
              {data.week.map((d) => <span key={d.date} role="cell" className={cx(planStyles.totalsRow, planStyles.eatenNum)}>{d.eaten ? Math.round(d.eaten.kcal) : <span aria-label={MEAL_PLAN_TEXT.notLogged}>–</span>}</span>)}
            </div>
          </div>
        </div>
        <ul className={planStyles.counts} aria-label="This week in numbers" data-testid="plan-counts">
          <li><Mark mark="tick" label="" /><span>{MEAL_PLAN_TEXT.asPlanned}</span><strong>{counts.asPlanned}</strong></li>
          <li><Mark mark="swap" label="" /><span>{MEAL_PLAN_TEXT.swapped}</span><strong>{counts.swapped}</strong></li>
          <li><Mark mark="pencil" label="" /><span>{MEAL_PLAN_TEXT.other}</span><strong>{counts.other}</strong></li>
          <li><Mark mark="none" label="" /><span>{MEAL_PLAN_TEXT.notLogged}</span><strong>{counts.notLogged}</strong></li>
          {counts.freeDays > 0 ? <li><Mark mark="dash" label="" /><span>Free {counts.freeDays === 1 ? 'day' : 'days'}</span><strong>{counts.freeDays}</strong></li> : null}
        </ul>
        {summary.plannedPerDay !== null ? (
          <p className={cx(styles.muted, planStyles.num)}>
            {groupNumber(summary.plannedPerDay)} kcal planned per day{summary.eatenPerDay !== null ? `, ${groupNumber(summary.eatenPerDay)} kcal eaten per day on days logged` : ''}.
          </p>
        ) : null}
      </Card>

      <Card className={styles.card} data-testid="plan-swaps">
        <h2 className={styles.heading}>Swaps this week</h2>
        {data.swaps.some((s) => s.unread) ? (
          <Button variant="quiet" size="compact" onClick={() => void markAll()} data-testid="plan-swaps-mark-all">Mark all read</Button>
        ) : null}
        {data.swaps.length === 0 ? (
          <p className={styles.muted}>No swaps this week.</p>
        ) : (
          <ul className={planStyles.swaps}>
            {data.swaps.map((s) => (
              <li key={`${s.date}-${s.slot}`} className={cx(planStyles.swap, s.unread && planStyles.swapUnread)} data-unread={s.unread ? 'true' : undefined}>
                <strong>{s.unread ? <span className={planStyles.dot} role="img" aria-label="Unread" /> : null}{longDay(s.date)} {s.slot.toLowerCase()}</strong>
                <span className={styles.muted}>Planned: {s.planned || 'Nothing'}</span>
                <span>Swapped to: {s.chosen}</span>
                <span className={styles.muted}>{s.eaten ? 'Logged' : 'Not logged yet'}</span>
                {s.unread && s.noteId ? (
                  <Button variant="quiet" size="compact" onClick={() => void markOne(s.noteId!)}>Mark read</Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing ? <EditDayDialog assignmentId={assignment.id} planMeals={data.planMeals} dates={data.week.map((d) => d.date)} today={data.today} onDone={() => void after()} onClose={() => setEditing(false)} /> : null}
      {ending ? <EndDialog assignmentId={assignment.id} planName={assignment.planName} firstName={name} startsOn={assignment.startsOn} endsOn={assignment.endsOn} today={data.today} onDone={() => void after()} onClose={() => setEnding(false)} /> : null}
    </>
  );
}

function EditDayDialog({ assignmentId, planMeals, dates, today, onDone, onClose }: { assignmentId: string; planMeals: PlanMeal[]; dates: string[]; today: string; onDone: () => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [day, setDay] = useState(dates.includes(today) ? today : dates[0]!);
  const [slot, setSlot] = useState<MealPlanSlot>('Lunch');
  const [mode, setMode] = useState<'reset' | 'clear' | 'meal' | 'quick'>('reset');
  const [chosen, setChosen] = useState<NewItem | null>(null);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<NewItem[]>([]);
  const mine = [...planMeals.filter((m) => m.slot === slot), ...planMeals.filter((m) => m.slot !== slot)];
  useEffect(() => {
    if (!searching) return () => {};
    let live = true;
    const t = setTimeout(() => {
      void searchPlanSources(q).then((r) => {
        if (live && r.ok) setFound([...r.recipes, ...r.coachMeals]);
      });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, searching]);
  const [line, setLine] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const n = (s: string) => (Number.isFinite(Number(s)) && s.trim() !== '' ? Number(s) : 0);
  const ok = mode === 'meal' ? chosen !== null : mode !== 'quick' || (line.name.trim() !== '' && n(line.kcal) > 0);

  async function save() {
    setPending(true);
    setError(null);
    const out = await setMealPlanDay(assignmentId, day, slot, mode === 'meal' && chosen ? { mode: 'item', item: chosen } : mode === 'quick' ? { mode, name: line.name, kcal: n(line.kcal), protein: n(line.protein), carbs: n(line.carbs), fat: n(line.fat) } : { mode: mode === 'meal' ? 'reset' : mode });
    setPending(false);
    if (!out.ok) return setError(out.code);
    onDone();
    void ref.current?.close();
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-edit-day"
      title="Edit a day"
      subtitle="Change one meal for this client only. The plan itself stays as it is."
      onClose={onClose}
      busy={pending}
      size="medium"
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>Cancel</Button>
          <Button onClick={() => void save()} pending={pending} disabled={!ok} disabledReason={mode === 'meal' ? 'Pick a meal' : 'Add a name and calories'} data-testid="edit-day-save" phSafe>Save</Button>
        </>
      }
    >
      <div className={planStyles.row2}>
        <label className={planStyles.field}>
          <span>Day</span>
          <select className={planStyles.input} value={day} onChange={(e) => setDay(e.target.value)} aria-label="Day">
            {dates.filter((d) => d >= addDays(today, -7)).map((d) => <option key={d} value={d}>{longDay(d)}</option>)}
          </select>
        </label>
        <label className={planStyles.field}>
          <span>Meal</span>
          <select className={planStyles.input} value={slot} onChange={(e) => setSlot(e.target.value as MealPlanSlot)} aria-label="Meal">
            {SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>
      <label className={planStyles.radio}><input type="radio" name="day-mode" checked={mode === 'reset'} onChange={() => setMode('reset')} /> Back to the plan</label>
      <label className={planStyles.radio}><input type="radio" name="day-mode" checked={mode === 'clear'} onChange={() => setMode('clear')} /> Nothing planned for this meal</label>
      <label className={planStyles.radio}><input type="radio" name="day-mode" checked={mode === 'meal'} onChange={() => setMode('meal')} data-testid="edit-day-meal" /> A meal from the plan or a recipe</label>
      <label className={planStyles.radio}><input type="radio" name="day-mode" checked={mode === 'quick'} onChange={() => setMode('quick')} data-testid="edit-day-quick" /> A quick line</label>
      {mode === 'meal' ? (
        <div className={planStyles.field}>
          <ul className={planStyles.picks} aria-label="Plan meals">
            {mine.map((m, i) => <PickRow key={`${m.item.kind}-${m.item.refId ?? m.item.name}-${i}`} item={m.item} chosen={chosen} onPick={setChosen} />)}
            {mine.length === 0 ? <li className={styles.muted}>No meals in this plan to pick from.</li> : null}
          </ul>
          {searching ? (
            <>
              <input className={planStyles.input} type="search" aria-label="Search all recipes" placeholder="Search all recipes" value={q} onChange={(e) => setQ(e.target.value)} data-testid="edit-day-search" autoComplete="off" />
              <ul className={planStyles.picks} aria-label="Recipes found">
                {found.map((f) => <PickRow key={`${f.kind}-${f.refId}`} item={f} chosen={chosen} onPick={setChosen} />)}
              </ul>
            </>
          ) : (
            <Button variant="secondary" size="compact" onClick={() => setSearching(true)} data-testid="edit-day-search-open" phSafe>Search all recipes</Button>
          )}
        </div>
      ) : null}
      {mode === 'quick' ? (
        <>
          <label className={planStyles.field}>
            <span>Name</span>
            <input className={planStyles.input} value={line.name} maxLength={40} onChange={(e) => setLine({ ...line, name: e.target.value })} aria-label="Name" data-testid="edit-day-name" />
          </label>
          <div className={planStyles.row2}>
            {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
              <label key={k} className={planStyles.field}>
                <span>{k === 'kcal' ? 'kcal' : `${k[0]!.toUpperCase()}${k.slice(1)} g`}</span>
                <input className={cx(planStyles.input, planStyles.num)} inputMode="decimal" value={line[k]} onChange={(e) => setLine({ ...line, [k]: e.target.value })} aria-label={k === 'kcal' ? 'kcal' : `${k} g`} data-testid={`edit-day-${k}`} />
              </label>
            ))}
          </div>
        </>
      ) : null}
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

function EndDialog({ assignmentId, planName, firstName, startsOn, endsOn, today, onDone, onClose }: { assignmentId: string; planName: string; firstName: string; startsOn: string; endsOn: string; today: string; onDone: () => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  async function end() {
    setPending(true);
    setError(null);
    const out = await endMealPlan(assignmentId, endPlanLastDay(startsOn, endsOn, today));
    setPending(false);
    if (!out.ok) return setError(out.code);
    onDone();
    void ref.current?.close();
  }
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-end"
      title="End this plan?"
      subtitle={planName}
      role="alertdialog"
      onClose={onClose}
      busy={pending}
      size="medium"
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>Keep plan</Button>
          <Button variant="danger" onClick={() => void end()} pending={pending} data-testid="end-plan-confirm" phSafe>End plan</Button>
        </>
      }
    >
      <p>{firstName} stops seeing this plan from today. What they logged stays in their history.</p>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

function PickRow({ item, chosen, onPick }: { item: NewItem; chosen: NewItem | null; onPick: (i: NewItem) => void }) {
  const on = chosen !== null && chosen.kind === item.kind && chosen.refId === item.refId && chosen.name === item.name;
  return (
    <li>
      <button type="button" className={cx(planStyles.pickBtn, on && planStyles.pickOn)} aria-pressed={on} onClick={() => onPick(item)} data-testid="edit-day-pick">
        <span>{item.name}</span>
        <span className={planStyles.num}>{groupNumber(Math.round(item.kcal))} kcal</span>
      </button>
    </li>
  );
}
