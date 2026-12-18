'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { groupNumber, type ErrorCode, type MealPlanSlot } from '@caltracker/shared';
import { MEAL_PLAN_LIMITS, MEAL_PLAN_SLOTS, validateMealPlan } from '@caltracker/shared';
import { Button, ErrorText, PageHeader, PainterCard, PhoneActionBar, SectionLabel, Segment, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import {
  addToCell,
  cellGroups,
  cellItems,
  copyDay,
  copyWeek,
  dayChip,
  dayName,
  dayTotals,
  removeItem,
  swapItem,
  toPlanItems,
  type BuilderItem,
  type Cell,
  type NewItem,
} from '@/lib/meal-plan-builder';
import type { PlanDetail } from '@/lib/meal-plans';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { NutritionTabs } from '../nutrition-tabs';
import nutriStyles from '../nutrition.module.css';
import { archiveMealPlan, saveMealPlan } from './actions';
import { AddPanel } from './add-panel';
import { AssignDialog } from './assign-dialog';
import { FitChipButton } from './fit-chip';
import styles from './plans.module.css';

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const WEEK_CHOICES = [1, 2, 3, 4] as const;
const slotWord = (s: MealPlanSlot) => s.toLowerCase();
const signature = (name: string, note: string, cycle: number, items: readonly BuilderItem[]) =>
  JSON.stringify([name, note, cycle, items.map((i) => [i.week, i.day, i.slot, i.position, i.altGroup, i.kind, i.refId, i.servingLabel, i.quantity, i.name, i.kcal, i.protein, i.carbs, i.fat])]);

type Adding = { cell: Cell; swapKey: string | null };

/**
 * The meal plan builder (mockup 3): a week grid of meals by day. Tap a cell to swap or remove what is in it, add to it
 * or offer a choice (up to 3 options). Each day shows its total with a tick, an arrow with a percent, or a dashed dash
 * (a free day), checked against the optional day target. A plan never changes a client's targets.
 *
 * Phone width (mockup 3, "Phone width 390"): the same grid shows one day per screen, picked from a Mon to Sun control,
 * with the meals stacked; the action bar keeps Save and Discard and the assign actions sit at the end of the page.
 */
export function PlanBuilder({ detail, workspaceId, openAssignFor }: { detail: PlanDetail | null; workspaceId: string; openAssignFor: string | null }) {
  const router = useRouter();
  const [planId, setPlanId] = useState<string | null>(detail?.id ?? null);
  const [name, setName] = useState(detail?.name ?? '');
  const [note, setNote] = useState(detail?.note ?? '');
  const [cycle, setCycle] = useState(detail?.cycleWeeks ?? 1);
  const [items, setItems] = useState<BuilderItem[]>(detail?.items ?? []);
  const [week, setWeek] = useState(1);
  // The day on screen at phone width (one day per screen); wider screens show all seven and ignore it.
  const [phoneDay, setPhoneDay] = useState<number>(1);
  const [target, setTarget] = useState('');
  const [open, setOpen] = useState<Cell | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [copying, setCopying] = useState(false);
  const [assigning, setAssigning] = useState(openAssignFor !== null && detail !== null);
  const [baseline, setBaseline] = useState(() => signature(detail?.name ?? '', detail?.note ?? '', detail?.cycleWeeks ?? 1, detail?.items ?? []));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [removing, setRemoving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const dirty = signature(name, note, cycle, items) !== baseline;
  const guard = useUnsavedGuard(dirty, { parentHref: '/nutrition/plans' });
  const targetKcal = Number(target.replace(',', '.')) > 0 ? Number(target.replace(',', '.')) : null;
  const shownWeek = Math.min(week, cycle);
  const checked = validateMealPlan({ name, note, cycleWeeks: cycle, items: toPlanItems(items.filter((i) => i.week <= cycle)) });

  useEffect(() => {
    if (!open) return () => {};
    const off = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element | null)?.closest?.('[data-cell-wrap]')) setOpen(null);
    };
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', off);
    return () => {
      document.removeEventListener('pointerdown', off);
      document.removeEventListener('keydown', off);
    };
  }, [open]);

  function onAdd(item: NewItem, asChoice: boolean): string | null {
    if (!adding) return null;
    const { cell, swapKey } = adding;
    if (swapKey) {
      setItems((cur) => swapItem(cur, swapKey, item));
      return null;
    }
    const first = cellItems(items, cell)[0];
    const out = addToCell(items, cell, item, asChoice && first ? { choiceWith: first.key } : {});
    if (out.problem) return out.problem;
    setItems(out.items);
    return null;
  }

  async function save(): Promise<string | null> {
    setPending(true);
    setError(null);
    const out = await saveMealPlan({ id: planId, name, note, cycleWeeks: cycle, items });
    setPending(false);
    if (!out.ok) {
      setError({ code: out.code });
      return null;
    }
    setPlanId(out.planId);
    setBaseline(signature(name, note, cycle, items));
    return out.planId;
  }

  async function saveAndLeave() {
    const id = await save();
    if (!id) return;
    await guard.release();
    router.push('/nutrition/plans');
    router.refresh();
  }

  async function saveThenAssign() {
    const id = await save();
    if (!id) return;
    await guard.release();
    router.replace(`/nutrition/plans/${id}?assign=1`);
    router.refresh();
  }

  async function cancel() {
    if (!(await guard.confirm())) return;
    await guard.release();
    router.push('/nutrition/plans');
  }

  async function archive() {
    if (!planId) return;
    const out = await archiveMealPlan(planId, name);
    if (!out.ok) return setError({ code: out.code });
    await guard.release();
    router.replace('/nutrition/plans');
    router.refresh();
  }

  const status = pending ? 'Saving…' : planId === null ? null : dirty ? 'Unsaved changes' : 'All changes saved';
  const problems = [...checked.errors];
  const canSave = name.trim() !== '' && items.length > 0 && problems.length === 0;

  const assignActions = (testId: string) => (
    <>
      {planId !== null ? (
        <Button variant="secondary" onClick={() => setAssigning(true)} disabled={dirty || !detail || detail.items.length === 0} disabledReason={dirty ? 'Save your changes first' : 'Save the plan first'} phSafe data-testid={testId}>
          Assign to clients
        </Button>
      ) : null}
      {dirty && canSave && planId === null ? (
        <Button variant="secondary" onClick={() => void saveThenAssign()} pending={pending} phSafe>
          Save and assign
        </Button>
      ) : null}
    </>
  );

  return (
    <div className={nutriStyles.page} ref={rootRef}>
      <div className={nutriStyles.inner}>
        <PageHeader title="Nutrition" titleAs="p" />
        <NutritionTabs current="plans" />
        <form onSubmit={(e) => { e.preventDefault(); void saveAndLeave(); }} className={nutriStyles.form} aria-labelledby="plan-title" noValidate>
          <PageHeader titleId="plan-title" title={planId === null ? 'New meal plan' : name.trim() || 'Meal plan'} back={{ href: '/nutrition/plans', label: 'All meal plans' }} subtitle="A plan is a guide for meals. It never changes a client's targets." />

          <PainterCard variant="l1" className={styles.block}>
            <label className={styles.field}>
              <span className={styles.label}>Name</span>
              <input className={styles.input} value={name} maxLength={MEAL_PLAN_LIMITS.nameMax + 10} onChange={(e) => setName(e.target.value)} data-testid="plan-name" autoComplete="off" />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Note (optional)</span>
              <textarea className={styles.textarea} rows={2} value={note} maxLength={MEAL_PLAN_LIMITS.noteMax + 10} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className={cx(styles.row2, styles.settings)}>
              <label className={styles.field}>
                <span className={styles.label}>Repeats every</span>
                <select className={styles.select} value={cycle} onChange={(e) => { setCycle(Number(e.target.value)); setWeek(1); }} data-testid="plan-cycle">
                  {WEEK_CHOICES.map((n) => <option key={n} value={n}>{n === 1 ? '1 week' : `${n} weeks`}</option>)}
                </select>
              </label>
              <label className={styles.field} data-testid="plan-target-field">
                <span className={styles.label}>Check fit against a day target <span className={styles.optional}>(optional)</span></span>
                <span className={styles.unitField}>
                  <input className={cx(styles.input, styles.num)} inputMode="numeric" placeholder="For example 1800" aria-label="Day target in kcal" value={target} onChange={(e) => setTarget(e.target.value)} data-testid="plan-target" />
                  <span className={styles.unit} aria-hidden="true">kcal</span>
                </span>
              </label>
            </div>
          </PainterCard>

          <PainterCard variant="l1" className={styles.block}>
            <div className={styles.toolbar}>
              {cycle > 1 ? (
                <Segment className={cx(styles.weeks)} options={Array.from({ length: cycle }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` }))} value={String(shownWeek)} onChange={(v) => setWeek(Number(v))} aria-label="Week of the cycle" />
              ) : (
                <SectionLabel as="h3">Week 1</SectionLabel>
              )}
              {cycle > 1 ? <span className={styles.hint}>Repeats every {cycle} weeks</span> : null}
              <span className={styles.spacer} />
              <Button variant="secondary" size="compact" className={styles.copyBtn} onClick={() => setCopying(true)} disabled={items.length === 0} disabledReason="Add a meal first" phSafe data-testid="copy-open">
                Copy day
              </Button>
              {items.length === 0 ? <span className={cx(styles.hint, styles.copyReason)} data-testid="copy-reason">Add a meal first, then you can copy the day.</span> : null}
            </div>
            <Segment className={cx(styles.dayTabs)} options={DAYS.map((d) => ({ value: String(d), label: dayName(d) }))} value={String(phoneDay)} onChange={(v) => { setPhoneDay(Number(v)); setOpen(null); }} aria-label="Day of the week" />
            <div className={styles.gridWrap}>
              <div className={styles.grid} role="grid" aria-label={`Meal plan, week ${shownWeek}`}>
                <div role="row" className={cx(styles.gridRow, styles.headRow)}>
                  <div />
                  {DAYS.map((d) => <div key={d} role="columnheader" className={styles.dayHead}>{dayName(d)}</div>)}
                </div>
                {MEAL_PLAN_SLOTS.map((slot) => (
                  <div key={slot} role="row" className={styles.gridRow}>
                    <div role="rowheader" className={styles.slotName}>{slot}</div>
                    {DAYS.map((day) => {
                      const cell: Cell = { week: shownWeek, day, slot };
                      const here = cellItems(items, cell);
                      const isOpen = open?.week === shownWeek && open.day === day && open.slot === slot;
                      return (
                        <div key={day} role="gridcell" className={cx(styles.cellWrap, day !== phoneDay && styles.otherDay)} data-cell-wrap="">
                          <button
                            type="button"
                            className={cx(styles.cell, here.length === 0 && styles.cellEmpty, isOpen && styles.cellSelected, here.some((i) => i.kind === 'pick') && styles.book)}
                            aria-expanded={isOpen}
                            aria-label={`${dayName(day)} ${slotWord(slot)}: ${here.length === 0 ? 'Free. Add a meal' : here.map((i) => i.name).join(', ')}`}
                            onClick={() => (here.length === 0 ? setAdding({ cell, swapKey: null }) : setOpen(isOpen ? null : cell))}
                            data-testid={`cell-${day}-${slot}`}
                          >
                            {here.length === 0 ? (
                              <span>Free</span>
                            ) : (
                              cellGroups(here).map((g, gi) =>
                                g.options.length > 1 ? (
                                  <span key={gi} className={styles.choice}>
                                    <span className={styles.choiceTag}>Choose 1</span>
                                    {g.options.map((o) => <Line key={o.key} item={o} />)}
                                  </span>
                                ) : (
                                  <Line key={g.options[0]!.key} item={g.options[0]!} />
                                ),
                              )
                            )}
                          </button>
                          {isOpen ? (
                            <div className={styles.pop} role="group" aria-label={`${dayName(day)} ${slotWord(slot)}`} data-testid="cell-pop">
                              {here.map((i) => (
                                <div key={i.key} className={styles.popRow}>
                                  <span className={styles.item}>
                                    <span className={styles.itemName}>{i.name}</span>
                                    <span className={styles.itemSub}>{i.kind === 'pick' ? `Up to ${groupNumber(i.kcal)} kcal` : `${groupNumber(i.kcal)} kcal`}</span>
                                  </span>
                                  <span className={styles.toolbar}>
                                    <Button variant="quiet" size="compact" onClick={() => { setAdding({ cell, swapKey: i.key }); setOpen(null); }} aria-label={`Swap ${i.name}`} data-testid="swap-item">Swap</Button>
                                    <Button variant="quiet" size="compact" onClick={() => setItems((cur) => removeItem(cur, i.key))} aria-label={`Remove ${i.name}`} data-testid="remove-item">×</Button>
                                  </span>
                                </div>
                              ))}
                              <Button variant="secondary" size="compact" onClick={() => { setAdding({ cell, swapKey: null }); setOpen(null); }} data-testid="add-item" phSafe>
                                + Add to {slotWord(slot)}
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ))}
                <div role="row" className={cx(styles.gridRow, styles.totalRow)}>
                  <div role="rowheader" className={styles.totalsLabel}>Day total</div>
                  {DAYS.map((day) => {
                    const t = dayTotals(items, shownWeek, day);
                    return (
                      <div key={day} role="gridcell" className={cx(styles.totals, day !== phoneDay && styles.otherDay)} data-testid={`total-${day}`}>
                        {t ? <span className={styles.totalNum}>{groupNumber(t.kcal)}<span className={styles.totalUnit}> kcal</span></span> : null}
                        <FitChipButton chip={dayChip(t ? t.kcal : null, targetKcal)} />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <p className={styles.hint}>Recipes in this plan are shared with a client when you assign the plan to them.</p>
          </PainterCard>

          {problems.length > 0 && items.length > 0 ? <ErrorText code="meal_plan_invalid" safe>{problems[0]}</ErrorText> : null}
          {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
          <PhoneActionBar status={status} label="Meal plan actions">
            <Button variant="secondary" onClick={() => void cancel()} disabled={pending} phSafe>
              {dirty ? 'Discard changes' : 'Close'}
            </Button>
            <span className={styles.wideOnly}>{assignActions('assign-open')}</span>
            <Button type="submit" pending={pending} disabled={!canSave || (!dirty && planId !== null)} disabledReason={name.trim() === '' ? 'Give the plan a name' : items.length === 0 ? 'Add a meal first' : problems[0] ?? 'No changes to save'} phSafe data-testid="plan-save">
              {pending ? 'Saving…' : 'Save plan'}
            </Button>
          </PhoneActionBar>
          {/* Phone: the bar keeps Save and Discard; the other actions sit at the end of the page (mockup 3). */}
          <div className={styles.phoneActions}>{assignActions('assign-open-phone')}</div>
          {planId !== null ? (
            <div className={styles.footerRow} style={{ justifyContent: 'flex-start' }}>
              <Button variant="quiet" onClick={() => setRemoving(true)} phSafe>Archive plan</Button>
            </div>
          ) : null}
          {removing ? (
            <div className={styles.note} role="group" aria-label="Archive this plan">
              <strong>Archive this plan?</strong>
              <span className={styles.hint}>It leaves your library. Clients already on it keep it until it ends.</span>
              <div className={styles.footerRow}>
                <Button variant="secondary" size="compact" onClick={() => setRemoving(false)} phSafe>Cancel</Button>
                <Button variant="danger" size="compact" onClick={() => void archive()} phSafe data-testid="archive-confirm">Archive</Button>
              </div>
            </div>
          ) : null}
        </form>
        {guard.prompt}
        {adding ? (
          <AddPanel
            title={`Add to ${dayName(adding.cell.day)} ${slotWord(adding.cell.slot)}`}
            slot={adding.cell.slot}
            canChoose={cellItems(items, adding.cell).length > 0}
            swapping={adding.swapKey !== null}
            onAdd={onAdd}
            onClose={() => setAdding(null)}
          />
        ) : null}
        {copying ? <CopyDialog cycle={cycle} week={shownWeek} onCopy={(fn) => setItems((cur) => fn(cur))} onClose={() => setCopying(false)} /> : null}
        {assigning && detail ? <AssignDialog plan={detail} workspaceId={workspaceId} preselect={openAssignFor} onClose={() => { setAssigning(false); if (openAssignFor) router.replace(`/nutrition/plans/${detail.id}`); }} /> : null}
      </div>
    </div>
  );
}

function Line({ item }: { item: BuilderItem }) {
  return (
    <span className={styles.item}>
      <span className={styles.itemName}>{item.name}</span>
      <span className={styles.itemSub}>{item.kind === 'pick' ? `Recipe book · up to ${groupNumber(item.kcal)} kcal` : `${groupNumber(item.kcal)} kcal`}</span>
    </span>
  );
}

import { AdaptiveDialog, type AdaptiveDialogHandle } from '@/components/ui';

function CopyDialog({ cycle, week, onCopy, onClose }: { cycle: number; week: number; onCopy: (fn: (items: BuilderItem[]) => BuilderItem[]) => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [kind, setKind] = useState<'day' | 'week'>('day');
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(2);
  const [toWeek, setToWeek] = useState(week === 1 && cycle > 1 ? 2 : 1);
  const [err, setErr] = useState<ErrorCode | null>(null);
  const bad = kind === 'day' ? from === to : toWeek === week;
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-copy"
      title="Copy"
      subtitle="Copying replaces what is on the day or week you copy to."
      onClose={onClose}
      size="medium"
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>Cancel</Button>
          <Button
            disabled={bad}
            disabledReason={kind === 'day' ? 'Pick two different days' : 'Pick a different week'}
            data-testid="copy-confirm"
            onClick={() => {
              onCopy((cur) => (kind === 'day' ? copyDay(cur, { week, day: from }, { week, day: to }) : copyWeek(cur, week, toWeek)));
              setErr(null);
              void ref.current?.close();
            }}
            phSafe
          >
            Copy
          </Button>
        </>
      }
    >
      <Segment options={[{ value: 'day', label: 'Copy day' }, ...(cycle > 1 ? [{ value: 'week', label: 'Copy week' }] : [])]} value={kind} onChange={(v) => setKind(v as 'day' | 'week')} aria-label="What to copy" />
      {kind === 'day' ? (
        <div className={styles.row2}>
          <label className={styles.field}>
            <span className={styles.label}>From</span>
            <select className={styles.select} value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label="From day">
              {DAYS.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>To</span>
            <select className={styles.select} value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label="To day">
              {DAYS.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
            </select>
          </label>
        </div>
      ) : (
        <label className={styles.field}>
          <span className={styles.label}>Copy week {week} to</span>
          <select className={styles.select} value={toWeek} onChange={(e) => setToWeek(Number(e.target.value))} aria-label="To week">
            {Array.from({ length: cycle }, (_, i) => i + 1).filter((n) => n !== week).map((n) => <option key={n} value={n}>Week {n}</option>)}
          </select>
        </label>
      )}
      {err ? <ErrorText code={err} /> : null}
    </AdaptiveDialog>
  );
}
