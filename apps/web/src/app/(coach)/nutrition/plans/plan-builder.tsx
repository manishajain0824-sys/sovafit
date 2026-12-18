'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { groupNumber, type ErrorCode, type MealPlanSlot } from '@caltracker/shared';
import { MEAL_PLAN_LIMITS, MEAL_PLAN_SLOTS, validateMealPlan } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, PageHeader, PainterCard, SectionLabel, Segment, type AdaptiveDialogHandle, type FieldError } from '@/components/ui';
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
  swapSuggestions,
  toPlanItems,
  type BuilderItem,
  type Cell,
  type NewItem,
} from '@/lib/meal-plan-builder';
import type { PlanDetail } from '@/lib/meal-plans';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import nutriStyles from '../nutrition.module.css';
import { archiveMealPlan, saveMealPlan } from './actions';
import { AddPanel } from './add-panel';
import { AssignDialog } from './assign-dialog';
import { FitChipButton } from './fit-chip';
import styles from './plans.module.css';

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const FULL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const WEEK_CHOICES = [1, 2, 3, 4] as const;
const slotWord = (s: MealPlanSlot) => s.toLowerCase();
const fullDay = (d: number) => FULL_DAYS[d - 1] ?? '';
const signed = (n: number) => (n > 0 ? `+${groupNumber(n)}` : n < 0 ? `−${groupNumber(-n)}` : '0');
const signature = (name: string, note: string, cycle: number, items: readonly BuilderItem[]) =>
  JSON.stringify([name, note, cycle, items.map((i) => [i.week, i.day, i.slot, i.position, i.altGroup, i.kind, i.refId, i.servingLabel, i.quantity, i.name, i.kcal, i.protein, i.carbs, i.fat])]);

/**
 * The meal plan builder, laid out as mockup 3 (owner, 19 Dec): the week tabs and the day target on one line, the week grid
 * beside an "Add to Tuesday lunch" panel, and one row of actions at the end. Tapping a meal selects it: the panel adds to
 * it (or offers a choice, up to 3 options) and a filled meal gets a swap button with quick picks from the plan. Each day
 * shows its total with a tick, an arrow with a percent, or a dashed dash (a free day), checked against the optional day
 * target. A plan never changes a client's targets.
 *
 * Phone width (mockup 3, "Phone width 390"): one day per screen, picked from a Mon to Sun control, the meals stacked, the
 * panel under the day and the actions at the end of the page. Between the two the panel sits under the full week grid.
 */
export function PlanBuilder({ detail, workspaceId, openAssignFor }: { detail: PlanDetail | null; workspaceId: string; openAssignFor: string | null }) {
  const router = useRouter();
  const [planId, setPlanId] = useState<string | null>(detail?.id ?? null);
  const [name, setName] = useState(detail?.name ?? '');
  const [note, setNote] = useState(detail?.note ?? '');
  const [cycle, setCycle] = useState(detail?.cycleWeeks ?? 1);
  const [items, setItems] = useState<BuilderItem[]>(detail?.items ?? []);
  // The meal the panel adds to. Its day is also the day on screen at phone width (one day per screen).
  const [picked, setPicked] = useState<Cell>({ week: 1, day: 1, slot: 'Breakfast' });
  const [target, setTarget] = useState('');
  const [targetFocus, setTargetFocus] = useState(false);
  // The meal whose swap pop-over is open, and the item the panel is replacing ("Search all recipes").
  const [open, setOpen] = useState<Cell | null>(null);
  const [swapKey, setSwapKey] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [assigning, setAssigning] = useState(openAssignFor !== null && detail !== null);
  const [baseline, setBaseline] = useState(() => signature(detail?.name ?? '', detail?.note ?? '', detail?.cycleWeeks ?? 1, detail?.items ?? []));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [removing, setRemoving] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  const dirty = signature(name, note, cycle, items) !== baseline;
  const guard = useUnsavedGuard(dirty, { parentHref: '/nutrition/plans' });
  const targetKcal = Number(target.replace(',', '.')) > 0 ? Number(target.replace(',', '.')) : null;
  // Reads "1,800" as in the mockup; plain digits while typing.
  const targetShown = !targetFocus && targetKcal !== null && /^\d+$/.test(target.trim()) ? groupNumber(targetKcal) : target;
  const shownWeek = Math.min(picked.week, cycle);
  const selected: Cell = { ...picked, week: shownWeek };
  const phoneDay = picked.day;
  const swapping = swapKey !== null ? items.find((i) => i.key === swapKey) ?? null : null;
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
    if (swapping) {
      setItems((cur) => swapItem(cur, swapping.key, item));
      setSwapKey(null);
      return null;
    }
    const first = cellItems(items, selected)[0];
    const out = addToCell(items, selected, item, asChoice && first ? { choiceWith: first.key } : {});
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
  const saveReason = name.trim() === '' ? 'Give the plan a name' : items.length === 0 ? 'Add a meal first' : problems[0];
  const isPicked = (c: Cell) => c.week === selected.week && c.day === selected.day && c.slot === selected.slot;
  // On a phone the panel sits under the day: bring it into view when there is nothing else to do with the meal.
  const showPanel = () => requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));

  function pick(cell: Cell, toPanel: boolean) {
    setPicked(cell);
    setSwapKey(null);
    setOpen(null);
    if (toPanel) showPanel();
  }

  return (
    <div className={styles.page}>
      <div className={nutriStyles.inner}>
        <div className={nutriStyles.form} role="group" aria-labelledby="plan-title">
          <PageHeader titleId="plan-title" title={name.trim() || (planId === null ? 'New meal plan' : 'Meal plan')} back={{ href: '/nutrition/plans', label: 'All meal plans' }} subtitle="A plan is a guide for meals. It never changes a client's targets." />

          {/* Not in mockup 3 (it shows a named plan): the plan still needs its name, note and cycle length. */}
          <PainterCard variant="l1" className={cx(styles.block, styles.details)}>
            <label className={styles.field}>
              <span className={styles.label}>Name</span>
              <input className={styles.input} value={name} maxLength={MEAL_PLAN_LIMITS.nameMax + 10} onChange={(e) => setName(e.target.value)} data-testid="plan-name" autoComplete="off" />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Repeats every</span>
              <select className={styles.select} value={cycle} onChange={(e) => { setCycle(Number(e.target.value)); pick({ ...picked, week: 1 }, false); }} data-testid="plan-cycle">
                {WEEK_CHOICES.map((n) => <option key={n} value={n}>{n === 1 ? '1 week' : `${n} weeks`}</option>)}
              </select>
            </label>
            <label className={cx(styles.field, styles.noteField)}>
              <span className={styles.label}>Note <span className={styles.optional}>(optional)</span></span>
              <textarea className={styles.textarea} rows={1} value={note} maxLength={MEAL_PLAN_LIMITS.noteMax + 10} onChange={(e) => setNote(e.target.value)} />
            </label>
          </PainterCard>

          <div className={styles.weekRow}>
            <Segment className={cx(styles.weeks)} options={Array.from({ length: cycle }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` }))} value={String(shownWeek)} onChange={(v) => pick({ ...picked, week: Number(v) }, false)} aria-label="Week of the cycle" />
            <span className={styles.meta}>{cycle > 1 ? `Repeats every ${cycle} weeks` : 'Repeats every week'}</span>
            <label className={styles.targetField} data-testid="plan-target-field">
              <span>Check fit against</span>
              <b>Day target</b>
              <input className={cx(styles.targetInput, styles.num)} inputMode="numeric" placeholder="optional" aria-label="Day target in kcal" value={targetShown} onChange={(e) => setTarget(e.target.value.replace(/,(?=\d{3})/g, ''))} onFocus={() => setTargetFocus(true)} onBlur={() => setTargetFocus(false)} data-testid="plan-target" style={{ width: `${(targetShown || 'optional').length + 1}ch` }} />
              <b>kcal</b>
            </label>
          </div>

          <div className={styles.cols}>
            <PainterCard variant="hero" className={styles.gridCard}>
              <Segment className={cx(styles.dayTabs)} options={DAYS.map((d) => ({ value: String(d), label: dayName(d) }))} value={String(phoneDay)} onChange={(v) => pick({ ...picked, day: Number(v) }, false)} aria-label="Day of the week" />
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
                      const on = isPicked(cell);
                      const isOpen = open?.week === shownWeek && open.day === day && open.slot === slot;
                      const groups = cellGroups(here);
                      const only = here.length === 1 ? here[0]! : null;
                      return (
                        <div key={day} role="gridcell" className={cx(styles.cellWrap, day !== phoneDay && styles.otherDay)} data-cell-wrap="">
                          <button
                            type="button"
                            className={cx(styles.cell, here.length === 0 && styles.cellEmpty, on && styles.cellSelected, isOpen && styles.cellSwap, on && here.length > 0 && styles.cellHasSwap, groups.some((g) => g.options.length > 1) && styles.cellChoice, here.some((i) => i.kind === 'pick') && styles.book)}
                            aria-pressed={on}
                            aria-label={`${dayName(day)} ${slotWord(slot)}: ${here.length === 0 ? 'Free. Add a meal' : here.map((i) => i.name).join(', ')}`}
                            onClick={() => pick(cell, here.length === 0)}
                            data-testid={`cell-${day}-${slot}`}
                          >
                            {here.length === 0 ? (
                              <span>Free</span>
                            ) : (
                              groups.map((g, gi) =>
                                g.options.length > 1 ? (
                                  <span key={gi} className={styles.choice}>
                                    <span className={styles.choiceTag}>Choose 1</span>
                                    {g.options.map((o) => <span key={o.key} className={styles.opt}><Line item={o} /></span>)}
                                  </span>
                                ) : (
                                  <Line key={g.options[0]!.key} item={g.options[0]!} />
                                ),
                              )
                            )}
                          </button>
                          {on && here.length > 0 ? (
                            <button type="button" className={styles.swapBtn} aria-label="Swap this meal" title="Swap this meal" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : cell)} data-testid="swap-open">
                              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8h11l-3-3M17 16H6l3 3" /></svg>
                            </button>
                          ) : null}
                          {isOpen ? (
                            <div className={cx(styles.pop, day > 4 && styles.popEnd)} role="group" aria-label={`Swap ${fullDay(day)} ${slotWord(slot)}`} data-testid="cell-pop">
                              <SectionLabel as="p" className={styles.panelTitle}>Swap {dayName(day)} {slotWord(slot)}</SectionLabel>
                              {only
                                ? swapSuggestions(items, only.key).map((sug) => (
                                    <button key={`${sug.item.kind}-${sug.item.refId}-${sug.item.name}-${sug.item.kcal}`} type="button" className={styles.popRow} onClick={() => { setItems((cur) => swapItem(cur, only.key, sug.item)); setOpen(null); }} data-testid="swap-suggestion">
                                      <span className={styles.rowText}>
                                        <b>{sug.item.name}</b>
                                        <span className={cx(styles.meta, styles.num)}>{groupNumber(sug.item.kcal)} kcal · {signed(sug.delta)}</span>
                                      </span>
                                      <span className={styles.chip}>Swap</span>
                                    </button>
                                  ))
                                : here.map((i) => (
                                    <div key={i.key} className={styles.popRow}>
                                      <span className={styles.rowText}>
                                        <b>{i.name}</b>
                                        <span className={cx(styles.meta, styles.num)}>{i.kind === 'pick' ? `Up to ${groupNumber(i.kcal)} kcal` : `${groupNumber(i.kcal)} kcal`}</span>
                                      </span>
                                      <button type="button" className={cx(styles.chip, styles.chipTap)} onClick={() => { setSwapKey(i.key); setOpen(null); showPanel(); }} aria-label={`Swap ${i.name}`} data-testid="swap-item">Swap</button>
                                      <button type="button" className={cx(styles.chip, styles.chipTap)} onClick={() => setItems((cur) => removeItem(cur, i.key))} aria-label={`Remove ${i.name}`} data-testid="remove-item">×</button>
                                    </div>
                                  ))}
                              {only ? (
                                <div className={styles.popFoot}>
                                  <button type="button" className={styles.quietLink} onClick={() => { setSwapKey(only.key); setOpen(null); showPanel(); }} data-testid="swap-item">Search all recipes</button>
                                  <button type="button" className={styles.quietLink} onClick={() => { setItems((cur) => removeItem(cur, only.key)); setOpen(null); }} aria-label={`Remove ${only.name}`} data-testid="remove-item">Remove</button>
                                </div>
                              ) : null}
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
                      <div key={day} role="gridcell" className={cx(styles.totals, !t && styles.totalsFree, day !== phoneDay && styles.otherDay)} data-testid={`total-${day}`}>
                        {t ? <span className={styles.totalNum}>{groupNumber(t.kcal)}<span className={styles.totalUnit}> kcal</span></span> : null}
                        <FitChipButton chip={dayChip(t ? t.kcal : null, targetKcal)} />
                      </div>
                    );
                  })}
                </div>
              </div>
            </PainterCard>

            <AddPanel
              key={`${selected.week}-${selected.day}-${selected.slot}-${swapping?.key ?? ''}`}
              panelRef={panelRef}
              title={`${swapping ? 'Swap' : 'Add to'} ${fullDay(selected.day)} ${slotWord(selected.slot)}`}
              slot={selected.slot}
              canChoose={cellItems(items, selected).length > 0}
              swapping={swapping ? swapping.name : null}
              onAdd={onAdd}
              onCancelSwap={() => setSwapKey(null)}
            />
          </div>

          {problems.length > 0 && items.length > 0 ? <ErrorText code="meal_plan_invalid" safe>{problems[0]}</ErrorText> : null}
          {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
          {/* Mockup 3: one row of actions at the end of the page, on every width. */}
          <div className={styles.acts} role="group" aria-label="Meal plan actions">
            <Button size="compact" onClick={() => void saveAndLeave()} pending={pending} disabled={!canSave || (!dirty && planId !== null)} disabledReason={saveReason ?? 'No changes to save'} phSafe data-testid="plan-save">
              {pending ? 'Saving…' : 'Save plan'}
            </Button>
            {planId !== null ? (
              <Button variant="secondary" size="compact" className={styles.pill} onClick={() => setAssigning(true)} disabled={dirty || !detail || detail.items.length === 0} disabledReason={dirty ? 'Save your changes first' : 'Save the plan first'} phSafe data-testid="assign-open">
                Assign to clients
              </Button>
            ) : (
              <Button variant="secondary" size="compact" className={styles.pill} onClick={() => void saveThenAssign()} disabled={!canSave || pending} disabledReason={saveReason ?? 'Saving'} phSafe data-testid="save-assign">
                Save and assign
              </Button>
            )}
            <Button variant="secondary" size="compact" className={styles.pill} onClick={() => setCopying(true)} disabled={items.length === 0} disabledReason="Add a meal first" phSafe data-testid="copy-open">
              Copy day
            </Button>
            <Button variant="quiet" size="compact" className={styles.discard} onClick={() => void cancel()} disabled={pending} phSafe data-testid="plan-discard">
              {dirty ? 'Discard changes' : 'Close'}
            </Button>
          </div>
          {status ? <p className={styles.hint} role="status" aria-live="polite" data-testid="plan-status">{status}</p> : null}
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
        </div>
        {guard.prompt}
        {copying ? <CopyDialog cycle={cycle} week={shownWeek} onCopy={(fn) => setItems((cur) => fn(cur))} onClose={() => setCopying(false)} /> : null}
        {assigning && detail ? <AssignDialog plan={detail} workspaceId={workspaceId} preselect={openAssignFor} onClose={() => { setAssigning(false); if (openAssignFor) router.replace(`/nutrition/plans/${detail.id}`); }} /> : null}
      </div>
    </div>
  );
}

function Line({ item }: { item: BuilderItem }) {
  return (
    <span className={styles.item}>
      <span className={styles.itemName}>{item.kind === 'pick' ? 'Recipe book' : item.name}</span>
      <span className={styles.itemSub}>{item.kind === 'pick' ? `Up to ${groupNumber(item.kcal)} kcal` : `${groupNumber(item.kcal)} kcal`}</span>
    </span>
  );
}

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
