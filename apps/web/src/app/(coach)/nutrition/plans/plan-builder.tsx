'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DAY_FLOOR_KCAL, ZIGZAG_MAX_HIGH_DAYS, addDays, clientFloorKcal, MEAL_PLAN_SLOTS, PLAN_DAY_WORDS, dayTotalMark, differsBox, onOtherPlanLine, otherPlanEntry, groupNumber, localToday, planDayTargets, planFooterLine, planIssueWords, sameWeekPlan, validateMealPlan, weekTotalLine, gramsKcal, goalDifference, type ErrorCode, type IsoDate, type MealPlanSlot, type PlanBase, type WeekPlan } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, PageHeader, type AdaptiveDialogHandle, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import {
  addToCell,
  cellGroups,
  cellTotals,
  cellItems,
  addToDays,
  copyDay,
  copyMealToDays,
  daysText,
  copyWeek,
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
import type { AssignClient, PlanDetail } from '@/lib/meal-plans';
import { idsToAssign, prefillRun, DEFAULT_WEEK_INPUTS, dayTargetsForSave, dayTargetsValid, gramsText, inputsFromPlan, inputsFromSaved, parseDailyKcal, saveLabel, tapHighDay, toWeekPlan, validIsoDate, type WeekInputs } from '@/lib/meal-plan-week';
import { createSaveRunner } from '@/lib/meal-plan-save';
import { takeMealFromSova } from '@/lib/sova/builder-handoff';
import { useDraftOwner } from '@/lib/use-page-draft';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import nutriStyles from '../nutrition.module.css';
import { archiveMealPlan, assignMealPlan, loadClientCalories, loadFoodNotesFor, loadHersFor, saveMealPlan } from './actions';
import { AddPanel, type AddPanelLeft } from './add-panel';
import { BookIcon } from './book-icon';
import { UndoToast } from '@/components/forms/undo-toast';
import { saveWeekPlan } from '../../clients/[clientId]/nutrition-tab/week-plan-actions';
import { FoodNotesRow } from './food-notes-row';
import type { FoodNotesData } from '@/lib/nutrition';
import { EditCaloriesDrawer } from './edit-calories-drawer';
import { goalSavedNote, weeklyRow, type CalorieFigures } from '@/lib/client-calories';
import { ClientCaloriesCard } from './client-calories-card';
import { PlanSettingsCard } from './plan-settings-card';
import { DayTargetCell, WARN, WeeklyPlanCard, extraErrorPlan } from './weekly-plan-card';
import styles from './plans.module.css';

/** JSON with sorted keys, to compare the saved day targets with what Save would send. */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const FULL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const slotWord = (s: MealPlanSlot) => s.toLowerCase();
// Drawing v7 (Luis, 28 Dec): under the Day total, one row per goal with only the difference (blue under, red over, green tick within 3 %).
const DIFF_ROWS = [['kcal', 'Calories'], ['protein', 'Protein'], ['carbs', 'Carbs'], ['fat', 'Fat']] as const;
const DIFF_MARK = { under: '\u25BC', over: '\u25B2', meets: '\u2713' } as const;
const fullDay = (d: number) => FULL_DAYS[d - 1] ?? '';
const signed = (n: number) => (n > 0 ? `+${groupNumber(n)}` : n < 0 ? `−${groupNumber(-n)}` : '0');
const signature = (name: string, note: string, cycle: number, items: readonly BuilderItem[], extra = '') =>
  JSON.stringify([extra, name, note, cycle, items.map((i) => [i.week, i.day, i.slot, i.position, i.altGroup, i.kind, i.refId, i.servingLabel, i.quantity, i.name, i.kcal, i.protein, i.carbs, i.fat])]);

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
const SLOT_ICON: Record<string, string> = {
  Breakfast: 'M3 18h18M7 18a5 5 0 0110 0M12 6v3M5 10l2 2M19 10l-2 2',
  Lunch: 'M4 11h16a8 8 0 01-16 0zM8 7c0-1 1-1 1-2M12 7c0-1 1-1 1-2',
  Dinner: 'M3 18h18M5 18a7 7 0 0114 0M12 8V6',
  Snack: 'M12 8c-3-2-7 0-6 5s4 8 6 6c2 2 5 0 6-6s-3-7-6-5zM12 8c0-2 1-3 2-3',
};

export function PlanBuilder({ detail, clients, preselect = null }: { detail: PlanDetail | null; clients: readonly AssignClient[]; /** `?assign=<client>`: that client's chip is in For from the start. */ preselect?: string | null }) {
  const router = useRouter();
  const [planId, setPlanId] = useState<string | null>(detail?.id ?? null);
  const [name, setName] = useState(detail?.name ?? '');
  const [note, setNote] = useState(detail?.note ?? '');
  const [cycle, setCycle] = useState(detail?.cycleWeeks ?? 1);
  const [items, setItems] = useState<BuilderItem[]>(detail?.items ?? []);
  // The meal the panel adds to. Its day is also the day on screen at phone width (one day per screen).
  const [picked, setPicked] = useState<Cell>({ week: 1, day: 1, slot: 'Breakfast' });
  const saved = inputsFromSaved(detail?.dayTargets);
  // Edit mode (Luis, 22 Dec): the clients already on this plan are in For, with Starts and Runs for worked from their runs.
  const todayLocal = localToday(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const existingIds = (detail?.runs ?? []).filter((r) => r.endsOn >= todayLocal).map((r) => r.clientId).filter((id, i, all) => all.indexOf(id) === i && clients.some((c) => c.id === id));
  const prefill = prefillRun((detail?.runs ?? []).filter((r) => r.endsOn >= todayLocal && existingIds.includes(r.clientId)), todayLocal);
  // ?assign=<client> (Assign a plan / Replace plan on her Nutrition tab): her chip is in For from the start, nothing to wait for.
  const preId = preselect !== null && clients.some((c) => c.id === preselect && c.paused !== true) && !existingIds.includes(preselect) ? preselect : null;
  const startPicked = preId !== null ? [...existingIds, preId] : existingIds;
  const onlyClient = startPicked.length === 1 ? clients.find((c) => c.id === startPicked[0]) ?? null : null;
  // Nothing saved (or {}, her own plan) must not invent higher days: one client starts from her own weekly plan, a template from the defaults.
  // A client whose weekly plan failed to load seeds nothing: her placeholder Linear is a guess, never her plan.
  const seedFrom = onlyClient && !onlyClient.hersFailed ? inputsFromPlan(onlyClient.hers.plan, DEFAULT_WEEK_INPUTS) : null;
  const startInputs: WeekInputs = preId !== null && seedFrom ? seedFrom : saved?.inputs ?? seedFrom ?? DEFAULT_WEEK_INPUTS;
  const startDaily = saved ? saved.dailyText ?? '' : detail ? '' : '2,000';
  const [inputs, setInputs] = useState<WeekInputs>(startInputs);
  // On an existing plan the saved inputs are not sent again until the coach touches the Weekly plan or changes who is in For.
  const [touched, setTouched] = useState(false);
  const [dailyText, setDailyText] = useState(startDaily);
  const [pickedIds, setPickedIds] = useState<string[]>(startPicked);
  const [startsOn, setStartsOn] = useState<IsoDate>(prefill?.startsOn ?? todayLocal);
  const [runWeeks, setRunWeeks] = useState(prefill?.runWeeks ?? 4);
  const [initialRun] = useState({ startsOn: prefill?.startsOn ?? todayLocal, runWeeks: prefill?.runWeeks ?? 4, content: signature('', '', detail?.cycleWeeks ?? 1, detail?.items ?? []) });
  // Steps already done by a Save that failed half way: Save retries only the step that failed (answer 5). One Save at a time.
  const [runner] = useState(createSaveRunner);
  // A new plan gets its id here, so a Save whose reply was lost and is tried again saves the same plan, not a second one.
  const newPlanId = useRef<string | null>(null);
  // A Save that stored the plan but failed a later step: what is stored is not what the page was opened with, so "saved" must not come back by undoing the edit.
  const storedPartly = useRef(false);
  const [showing, setShowing] = useState<string | null>(null);
  const [makeHers, setMakeHers] = useState(false);
  // A client's row read again after Try again (her weekly plan had failed to load).
  const [reloaded, setReloaded] = useState<Record<string, AssignClient>>({});
  // Frame 21: what the coach typed for a template comes back when the client is taken off again.
  const typedInputs = useRef<WeekInputs | null>(null);
  const [addedNote, setAddedNote] = useState(preId !== null && startPicked.length === 1);
  // The calories card: BMR and maintenance per client (loaded when a client is shown), goals saved here, the drawer.
  const [figures, setFigures] = useState<Record<string, CalorieFigures | { failed: ErrorCode }>>({});
  const [goals, setGoals] = useState<Record<string, number>>({});
  const [notesById, setNotesById] = useState<Record<string, FoodNotesData | null | 'failed'>>({});
  const asked = useRef({ figures: new Set<string>(), notes: new Set<string>() });
  // The goal-saved line belongs to the client whose goal was saved.
  const [goalSaved, setGoalSaved] = useState<{ id: string; note: string } | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  // The item the drawer is replacing (a tap on a one-meal cell opens the drawer in Swap with suggestions).
  const [swapKey, setSwapKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string; keys: string[] } | null>(null);
  const [weekPending, setWeekPending] = useState<string | null>(null);
  // Running just after a key that can change the select's value (not Enter/Space/Tab/Esc): a change while it runs only moves the choice.
  const keyTimer = useRef<number | null>(null);
  const [weekAsk, setWeekAsk] = useState<number | null>(null);
  const [copying, setCopying] = useState<boolean>(false);
  const [removing, setRemoving] = useState(false);
  const [baseline, setBaseline] = useState(() => signature(detail?.name ?? '', detail?.note ?? '', detail?.cycleWeeks ?? 1, detail?.items ?? [], JSON.stringify([startInputs, startDaily, existingIds, prefill?.startsOn ?? todayLocal, prefill?.runWeeks ?? 4, false])));
  const [pending, setPending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const archiveRunning = useRef(false);
  // The name as stored: Archive sends this one, never a name still being typed.
  const savedName = useRef(detail?.name ?? '');
  const [error, setErrorRaw] = useState<FieldError | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const setError = (e: FieldError | null) => { setErrorRaw(e); setStepError(null); };
  // The add / swap drawer (Addendum 4): closed until a cell is tapped.
  const [panelOpen, setPanelOpen] = useState(false);

  const formSig = JSON.stringify([inputs, dailyText, pickedIds, startsOn, runWeeks, makeHers]);
  const dirty = signature(name, note, cycle, items, formSig) !== baseline;
  const guard = useUnsavedGuard(dirty, { parentHref: '/nutrition/plans' });
  const picked_clients = pickedIds.map((id) => reloaded[id] ?? clients.find((c) => c.id === id)).filter((c): c is AssignClient => c !== undefined);
  const first = picked_clients[0] ?? null;
  // Billing can pause a client who is already on the plan. She stays in For, but Save leaves her out: one paused client would refuse everyone.
  const pausedIds = new Set(clients.filter((c) => c.paused === true).map((c) => c.id));
  const assignable = picked_clients.filter((c) => !pausedIds.has(c.id));
  const single = picked_clients.length === 1;
  // The client whose goal and weekly plan are on screen (the "Showing" switcher picks one when there are 2 or more).
  const shown = picked_clients.find((c) => c.id === showing) ?? first;
  const dailyKcal = parseDailyKcal(dailyText);
  const shownGoal = shown ? goals[shown.id] ?? shown.calories : null;
  const shownFig = shown ? figures[shown.id] : undefined;
  const shownFigures = shownFig && !('failed' in shownFig) ? shownFig : null;
  const shownFiguresFailed = shownFig && 'failed' in shownFig ? shownFig.failed : null;
  const shownHasGoal = shownGoal != null;
  const base: PlanBase | null = !shown
    ? dailyKcal === null ? null : { calories: dailyKcal }
    : shownHasGoal ? { calories: shownGoal, protein: shown.protein ?? 0, carbs: shown.carbs ?? 0, fat: shown.fat ?? 0 } : null;
  const hersFailedShown = shown?.hersFailed === true;
  const anyHersFailed = picked_clients.some((c) => c.hersFailed === true);
  const hersPlan: WeekPlan | null = shown && !hersFailedShown ? shown.hers.plan : null;
  const hersTraining = hersPlan?.pattern === 'training_rest';
  // Read only: 2 or more clients, one with no goal, or her plan is Training / rest. What shows is her own weekly plan.
  // N1: her higher days come from her scheduled workouts or are picked week by week, which this page cannot draw: read only.
  const followsHers = single && hersPlan?.pattern === 'zigzag' && (hersPlan.highDaysFrom === 'scheduled' || hersPlan.highDaysFrom === 'manual');
  const readOnly = picked_clients.length >= 2 || (single && (!shownHasGoal || hersTraining || followsHers));
  const viewInputs = readOnly && hersPlan && !hersTraining ? inputsFromPlan(hersPlan, DEFAULT_WEEK_INPUTS) : inputs;
  const plan: WeekPlan = readOnly && (hersTraining || followsHers) && hersPlan ? hersPlan : toWeekPlan(viewInputs);
  // Only a template (no client) has Zigzag off under 1,200; a client keeps it, as her app shows it.
  const zigzagIsOff = base !== null && !shown && base.calories < DAY_FLOOR_KCAL;
  const effectivePlan: WeekPlan = zigzagIsOff && plan.pattern === 'zigzag' ? { pattern: 'linear' } : plan;
  // Her scheduled or hand-picked higher days are known for her loaded week only: Starts in another week shows the dash, never a number we did not load.
  const shownFollows = hersPlan?.pattern === 'zigzag' && (hersPlan.highDaysFrom === 'scheduled' || hersPlan.highDaysFrom === 'manual');
  const outsideLoadedWeek = shownFollows && shown !== null && (startsOn < shown.hers.weekOf || startsOn > addDays(shown.hers.weekOf, 6));
  const daysRaw = base && !outsideLoadedWeek ? planDayTargets({ base, plan, ...(shown ? { weekOf: shown.hers.weekOf } : {}), trainingDays: new Set(shown?.hers.trainingDays ?? []) }).days : null;
  const negativeDay = (daysRaw ?? []).some((r) => r.kcal < 0);
  // Picture 18: a lower day that would go below 0 shows one red line (never a negative number) and blocks Save.
  const NEGATIVE_MSG = 'Lower days would go below 0 kcal. Lower the extra.';
  const noNegative = (w: ReturnType<typeof planIssueWords> | null) => (w && negativeDay ? { ...w, errors: [...w.errors, NEGATIVE_MSG], warnings: [], belowMinimum: null, blocksSave: true } : w);
  const issues = noNegative(base && !readOnly ? planIssueWords(base, plan, shown ? { clientName: shown.firstName } : {}) : null);
  // 18b: while the extra or the higher days are invalid the grid keeps the last valid numbers (never a negative or a made-up one); the first view falls back to the goal every day.
  // One exception (look 7 MUST 10, the approved picture): NO higher days at all shows the goal on all 7 days, none marked higher, even with an invalid extra (the extra is not used then); the errors stay and Save stays blocked. An invalid extra on its own, a day below 0 or below the minimum, or more than 3 higher days still hold.
  const planInvalid = (issues?.errors.length ?? 0) > 0;
  const noHigherDays = !readOnly && !zigzagIsOff && plan.pattern === 'zigzag' && plan.highDays.length === 0;
  // A template can make a lower day negative (extra too big): never print it, hold the last valid numbers instead.
  const holdBase = planInvalid || negativeDay;
  const holdDays = holdBase && !noHigherDays;
  const [lastValid, setLastValid] = useState<{ key: string; days: NonNullable<typeof daysRaw> } | null>(null);
  const daysKey = daysRaw === null ? '' : JSON.stringify(daysRaw);
  if (!holdBase && daysRaw !== null && lastValid?.key !== daysKey) setLastValid({ key: daysKey, days: daysRaw });
  const days = holdDays && base && daysRaw !== null
    ? (lastValid?.days ?? planDayTargets({ base, plan: { pattern: 'linear' } }).days)
    : daysRaw;
  const issuesPhone = noNegative(base && !readOnly ? planIssueWords(base, plan, { ...(shown ? { clientName: shown.firstName } : {}), phone: true }) : null);
  // N1 shows "Week N kcal" only: her higher days change week to week, so no "· N higher days".
  const weekLine = negativeDay ? 'Week – kcal' : days ? weekTotalLine(days, followsHers ? { pattern: 'linear' } : effectivePlan) : null;
  // A template with an empty Daily calories has no day targets yet: the Weekly plan controls wait, dimmed (frame 17a).
  const idle = picked_clients.length === 0 && dailyKcal === null;
  const shownId0 = shown?.id ?? null;
  const zigzagActive = viewInputs.pattern === 'zigzag' && !zigzagIsOff && !readOnly && !idle;
  const [blockedRaw, setBlockedRaw] = useState<{ day: number; sig: string } | null>(null);
  const MAX_HIGHER_MSG = `${ZIGZAG_MAX_HIGH_DAYS} higher days is the most. Switch another day off first.`;
  const shownHigher = (daysRaw ?? []).flatMap((r, i) => (r.higher ? [i + 1] : []));
  // The refused-tap error belongs to this exact state: a change of client, pattern or higher days clears it.
  const blockSig = `${shownId0}|${viewInputs.pattern}|${shownHigher.join(',')}`;
  const blockedDay = blockedRaw && blockedRaw.sig === blockSig && zigzagActive ? blockedRaw.day : null;
  const belowMinimumOpen = issues?.belowMinimum != null;
  const underRow = (() => {
    if (!issues) return { errors: [] as string[], warnings: [] as string[] };
    const inside = extraErrorPlan(issues.errors, viewInputs.extra).inside;
    return { errors: issues.errors.filter((_, i) => !inside.includes(i)), warnings: issues.belowMinimum ? [] : issues.warnings };
  })();
  // A paused client's weekly plan can't be changed either, so it is not offered.
  const differs = single && assignable.length === 1 && shownHasGoal && !hersTraining && !followsHers && !planInvalid && hersPlan && first ? differsBox(effectivePlan, hersPlan, first.firstName, { belowMinimumOpen }) : null;
  const matchesHers = hersTraining || followsHers || (single && hersPlan !== null && sameWeekPlan(effectivePlan, hersPlan));
  const willChangeHers = makeHers && differs !== null && !!first && !!hersPlan;
  const readOnlyNote = picked_clients.length >= 2 && shown ? PLAN_DAY_WORDS.readOnlyMany(shown.firstName) : single && hersTraining && first ? PLAN_DAY_WORDS.trainingRest(first.firstName) : single && followsHers && first && hersPlan?.pattern === 'zigzag' ? (hersPlan.highDaysFrom === 'manual' ? PLAN_DAY_WORDS.followsManual(first.firstName) : PLAN_DAY_WORDS.followsSchedule(first.firstName)) : null;
  // Only other-plan runs that assign_meal_plan would end: they end on or after Starts and start before the new run's last day.
  const otherPlansLine = onOtherPlanLine(picked_clients.flatMap((c) => {
    const e = otherPlanEntry(c.runs ?? [], { thisPlanId: planId, starts: startsOn, weeks: runWeeks, today: c.hers.today });
    return e ? [{ firstName: c.firstName || c.name, ...e }] : [];
  }));
  const shownId = shown?.id ?? null;
  // A reply is stored under the client it was asked for, so a late reply never lands under whoever is shown now.
  // "Open in the meal plan builder" in Sova's chat: its draft opens here once, unsaved.
  const owner = useDraftOwner();
  const isNewPlan = detail === null;
  useEffect(() => {
    const sova = isNewPlan && owner ? takeMealFromSova(owner) : null;
    if (!sova) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this tab's storage, which the server doesn't have
    setName(sova.name);
    setNote(sova.note);
    setCycle(sova.cycleWeeks);
    setItems(sova.items);
  }, [isNewPlan, owner]);
  useEffect(() => {
    if (!shownId || asked.current.figures.has(shownId)) return;
    asked.current.figures.add(shownId);
    const put = (v: CalorieFigures | { failed: ErrorCode }) => setFigures((f) => ({ ...f, [shownId]: v }));
    loadClientCalories(shownId).then((out) => put(out.ok ? out.figures : { failed: out.code }), () => put({ failed: 'request_invalid' }));
  }, [shownId]);
  const pickedKey = pickedIds.join(',');
  useEffect(() => {
    for (const id of pickedKey === '' ? [] : pickedKey.split(',')) {
      if (asked.current.notes.has(id)) continue;
      asked.current.notes.add(id);
      const put = (v: FoodNotesData | null | 'failed') => setNotesById((n) => ({ ...n, [id]: v }));
      loadFoodNotesFor(id).then((out) => put(out.ok ? out.notes : 'failed'), () => put('failed'));
    }
  }, [pickedKey]);
  const retryFigures = (id: string) => {
    setFigures((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== id)));
    const put = (v: CalorieFigures | { failed: ErrorCode }) => setFigures((f) => ({ ...f, [id]: v }));
    loadClientCalories(id).then((out) => put(out.ok ? out.figures : { failed: out.code }), () => put({ failed: 'request_invalid' }));
  };
  const latest = useRef({ touched, pickedIds });
  useEffect(() => { latest.current = { touched, pickedIds }; });
  const retryHers = (id: string) => {
    loadHersFor(id).then((out) => {
      if (!out.ok) return;
      setReloaded((r) => ({ ...r, [id]: out.client }));
      // One client, nothing typed yet, nothing saved on this plan: her real plan seeds the choices, as a normal load does.
      // Read when the reply arrives, not when Try again was clicked: edits or a swap made meanwhile win.
      const now = latest.current;
      if (now.pickedIds.length === 1 && now.pickedIds[0] === id && !now.touched && saved === null) setInputs((cur) => inputsFromPlan(out.client.hers.plan, cur));
    }, () => {});
  };
  const retryNotes = (id: string) => {
    asked.current.notes.delete(id);
    setNotesById((n) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== id)));
    asked.current.notes.add(id);
    loadFoodNotesFor(id).then((out) => setNotesById((n) => ({ ...n, [id]: out.ok ? out.notes : 'failed' })), () => setNotesById((n) => ({ ...n, [id]: 'failed' })));
  };
  const edit = (fn: (i: WeekInputs) => WeekInputs) => { setTouched(true); setBlockedRaw(null); setInputs(fn); };
  // Never a silent overwrite: a target week with meals opens the Copy dialog and its warning first.
  const copyWeekTo = (to: number) => {
    setWeekPending(null);
    if (items.some((i) => i.week === to)) setWeekAsk(to);
    else setItems((cur) => copyWeek(cur, shownWeek, to));
  };
  const tapDay = (day: number) => {
    if (!shownHigher.includes(day) && shownHigher.length >= ZIGZAG_MAX_HIGH_DAYS) { setBlockedRaw({ day, sig: blockSig }); return; }
    setBlockedRaw(null);
    edit((i) => tapHighDay(i, day, shownHigher));
  };
  function pickClient(id: string) {
    const c = clients.find((x) => x.id === id);
    if (!c || pickedIds.includes(id)) return;
    if (pickedIds.length === 0) {
      typedInputs.current = inputs;
      if (!c.hersFailed) setInputs(inputsFromPlan(c.hers.plan, inputs));
      setAddedNote(true);
      setMakeHers(false);
    }
    setPickedIds((cur) => [...cur, id]);
  }
  function unpickClient(id: string) {
    const rest = pickedIds.filter((x) => x !== id);
    setPickedIds(rest);
    setMakeHers(false);
    if (rest.length === 0) {
      if (typedInputs.current) setInputs(typedInputs.current);
      typedInputs.current = null;
      setAddedNote(false);
    } else if (rest.length === 1 && pickedIds[0] === id) {
      const c = clients.find((x) => x.id === rest[0]);
      if (c && !c.hersFailed) setInputs(inputsFromPlan(c.hers.plan, inputs));
    }
  }
  const shownWeek = Math.min(picked.week, cycle);
  const selected: Cell = { ...picked, week: shownWeek };
  const phoneDay = picked.day;
  // Drawing v7: the day goals the difference rows and the drawer's "kcal left" box compare with (none while a lower day
  // would go below 0). A gram row only when that goal is set: a client with no protein, carbs or fat goal shows calories only.
  const goalDays = days && !negativeDay ? days : null;
  const diffRows = goalDays ? DIFF_ROWS.filter(([k]) => k === 'kcal' || goalDays.every((r) => (r[k] ?? 0) > 0)) : [];
  const gramOn = (k: 'protein' | 'carbs' | 'fat') => diffRows.some(([x]) => x === k);
  const leftFor = (c: Cell): AddPanelLeft | null => {
    const r = goalDays?.[c.day - 1];
    if (!r) return null;
    return {
      day: fullDay(c.day),
      slot: c.slot,
      goal: { kcal: r.kcal, protein: gramOn('protein') ? r.protein : null, carbs: gramOn('carbs') ? r.carbs : null, fat: gramOn('fat') ? r.fat : null },
      meals: MEAL_PLAN_SLOTS.map((slot) => ({ slot, total: cellTotals(items, { week: c.week, day: c.day, slot }) })),
    };
  };
  const swapping = swapKey !== null ? items.find((i) => i.key === swapKey) ?? null : null;
  const checked = validateMealPlan({ name, note, cycleWeeks: cycle, items: toPlanItems(items.filter((i) => i.week <= cycle)) });

  function onAdd(item: NewItem, asChoice: boolean, days: readonly number[]): string | null {
    if (swapping && !asChoice) {
      setItems((cur) => swapItem(cur, swapping.key, item));
      setSwapKey(null);
      setPanelOpen(false);
      // The replacement keeps the old key: an earlier add's Undo would now delete it.
      setNotice(null);
      return null;
    }
    if (swapping) {
      const out = addToCell(items, selected, item, { choiceWith: swapping.key });
      if (out.problem) return out.problem;
      setItems(out.items);
      return null;
    }
    return added(addToDays(items, selected, item, days, { asChoice }), item.name, days);
  }

  /** An add or copy that worked: keep it, and say what went where with an Undo that takes all of it back. */
  function added(out: ReturnType<typeof addToDays>, what: string, days: readonly number[]): string | null {
    if (out.problem) return out.problem;
    setItems(out.items);
    setNotice((n) => ({ id: (n?.id ?? 0) + 1, text: `${what} added to ${slotWord(selected.slot)}, ${daysText(days)}`, keys: out.keys }));
    return null;
  }

  function onCopy(days: readonly number[]): string | null {
    const here = cellItems(items, selected);
    return added(copyMealToDays(items, selected, days), here.length === 1 ? here[0]!.name : slotWord(selected.slot), days);
  }

  // What Save sends as day_targets, worked out here so Save can stay off when the database would refuse it.
  const pickedChanged = pickedIds.length !== existingIds.length || pickedIds.some((id) => !existingIds.includes(id));
  // A failed weekly-plan read means we do not know whether this plan matches hers: send nothing rather than a guess.
  const dayTargets = anyHersFailed || (detail && !touched && !pickedChanged) ? undefined : dayTargetsForSave({
    clientCount: picked_clients.length,
    inputs,
    dailyKcal,
    clientHasGoal: shownHasGoal,
    matchesHers,
    belowMinimumOpen,
    hadSavedInputs: saved !== null,
    zigzagOff: zigzagIsOff,
  });
  const targetsOk = dayTargetsValid(dayTargets);
  // The card already says what is wrong and no number is marked red: "Check the highlighted numbers." would point at nothing.
  const unmarkedError = (issues?.errors.length ?? 0) > 0 && extraErrorPlan(issues!.errors, viewInputs.extra).fields.size === 0;

  // "Make this ... weekly plan" with a day under her recommended lowest saves; the coach is told, never blocked (Luis, 30 Dec).
  const hersMinimum = clientFloorKcal(first?.minCalories ?? null);
  const hersUnder = willChangeHers && days !== null ? hersMinimum - Math.min(...days.map((d) => d.kcal)) : 0;

  async function saveAndLeave() {
    // Nothing changed (All changes saved): Save just goes back to All meal plans, nothing is sent (Luis, 22 Dec).
    if (planId !== null && !dirty) {
      await guard.release();
      router.push('/nutrition/plans');
      return;
    }
    setPending(true);
    setError(null);
    const sig = signature(name, note, cycle, items, formSig);
    const out = await runner.run({
      sig,
      s1: async () => {
        newPlanId.current ??= crypto.randomUUID();
        const res = await saveMealPlan({ id: planId ?? newPlanId.current, name, note, cycleWeeks: cycle, items, ...(dayTargets !== undefined ? { dayTargets } : {}) });
        if (!res.ok) return res;
        setPlanId(res.planId);
        savedName.current = name;
        return { ok: true as const, planId: res.planId };
      },
      ids: () => {
        const contentChanged = storedPartly.current || signature('', '', cycle, items) !== initialRun.content || (dayTargets !== undefined && canon(dayTargets) !== canon(detail?.dayTargets ?? {}));
        const datesTouched = startsOn !== initialRun.startsOn || runWeeks !== initialRun.runWeeks;
        return idsToAssign({ pickedIds, existingIds, contentChanged, datesTouched }).filter((id) => !pausedIds.has(id));
      },
      s2: (id, ids) => assignMealPlan(id, ids, startsOn, runWeeks),
      s3: willChangeHers && first
        ? () => saveWeekPlan({ clientId: first.id, effectiveFrom: first.hers.today, plan: effectivePlan, hintsOn: first.hers.hintsOn, positiveOn: first.hers.positiveOn, note: first.hers.note, goal: null })
        : null,
    });
    if (out.kind === 'busy') return;
    if (out.kind === 'ok') {
      storedPartly.current = false;
      setPending(false);
      setBaseline(sig);
      await guard.release();
      router.push('/nutrition/plans');
      router.refresh();
      return;
    }
    setPending(false);
    if (out.kind === 's1') return setError({ code: out.code ?? 'meal_plan_save_failed' });
    setPlanId(out.planId);
    storedPartly.current = true;
    setBaseline(`stored:${sig}`);
    if (out.kind === 's2') {
      if (out.code !== null && out.code !== 'meal_plan_assign_failed') setErrorRaw({ code: out.code });
      const who = out.ids.length === 1 ? (clients.find((c) => c.id === out.ids[0])?.firstName || 'her') : `${out.ids.length} clients`;
      setStepError(`Plan saved. Couldn’t assign it to ${who}. Try again.`);
      return;
    }
    if (out.code !== null) setErrorRaw({ code: out.code });
    setStepError(`Plan saved and assigned. ${first?.firstName ?? 'Her'}’s weekly plan was not changed. Try again.`);
  }

  async function archive() {
    // A ref, not the state: the second tap of a quick double tap still sees the old state.
    if (!planId || archiveRunning.current || pending) return;
    archiveRunning.current = true;
    setArchiving(true);
    setError(null);
    const out = await archiveMealPlan(planId, savedName.current).catch(() => ({ ok: false as const, code: 'meal_plan_save_failed' as const }));
    if (!out.ok) {
      archiveRunning.current = false;
      setArchiving(false);
      return setError({ code: out.code });
    }
    await guard.release();
    router.replace('/nutrition/plans');
    router.refresh();
  }

  async function cancel() {
    if (!(await guard.confirm())) return;
    await guard.release();
    router.push('/nutrition/plans');
  }

  const problems = [...checked.errors];
  const canSave = name.trim() !== '' && items.length > 0 && problems.length === 0 && !(issues?.blocksSave ?? false) && targetsOk;
  const saveReason = name.trim() === '' ? 'Give the plan a name' : items.length === 0 ? 'Add a meal first' : problems[0] ?? issues?.errors[0] ?? (targetsOk ? undefined : 'Check the highlighted numbers.');
  const addedNotice = notice ? { id: notice.id, text: notice.text, done: () => setNotice(null), undo: () => { setItems((cur) => notice.keys.reduce(removeItem, cur)); setNotice(null); } } : null;
  const isPicked = (c: Cell) => c.week === selected.week && c.day === selected.day && c.slot === selected.slot;
  const showPanel = () => setPanelOpen(true);

  function pick(cell: Cell, toPanel: boolean) {
    setPicked(cell);
    setSwapKey(null);
    if (toPanel) showPanel();
  }

  return (
    <div className={styles.page}>
      <div className={nutriStyles.inner}>
        <div className={nutriStyles.form} role="group" aria-labelledby="plan-title">
          <PageHeader titleId="plan-title" title={detail ? 'Edit meal plan' : 'New meal plan'} back={{ href: '/nutrition/plans', label: 'All meal plans' }} subtitle="A plan is a guide for meals." className={styles.hdr} />

          {/* While Save or Archive runs, nothing can be typed or tapped: an edit made then would be lost when the page leaves. */}
          <div className={styles.saving} inert={pending || archiving} data-testid="plan-form">
          <PlanSettingsCard
            name={name}
            onName={setName}
            cycle={cycle}
            onCycle={(n) => { setCycle(n); pick({ ...picked, week: 1 }, false); }}
            note={note}
            onNote={setNote}
            clients={clients}
            pickedIds={pickedIds}
            onPick={pickClient}
            onUnpick={unpickClient}
            addedNote={addedNote && single && first && shownHasGoal ? `Now showing ${first.firstName}’s goal and weekly plan.` : null}
            otherPlansLine={otherPlansLine}
            startsOn={startsOn}
            onStarts={(d) => { if (validIsoDate(d)) setStartsOn(d); }}
            runWeeks={runWeeks}
            onRunWeeks={setRunWeeks}
          />

          {shown ? <ClientCaloriesCard names={picked_clients.map((c) => ({ id: c.id, firstName: c.firstName || c.name }))} showing={shown.id} onShow={setShowing} goal={shownGoal} {...(shown.id in figures ? { figures: shownFigures ?? null } : {})} figuresFailed={shownFiguresFailed} onRetryFigures={() => retryFigures(shown.id)} onEdit={() => setEditingGoal(true)}  >{picked_clients.filter((c) => c.id === shown.id).map((c) => <FoodNotesRow key={c.id} clientId={c.id} who={c.firstName || c.name} notes={notesById[c.id]} named={false} onRetry={() => retryNotes(c.id)} />)}</ClientCaloriesCard> : null}

          <div className={styles.cols}>
            <WeeklyPlanCard
              template={picked_clients.length === 0}
              dailyText={dailyText}
              onDaily={(v) => { setTouched(true); setDailyText(v); }}
              inputs={viewInputs}
              onPattern={(pattern) => edit((i) => ({ ...i, pattern }))}
              zigzagOff={issues?.zigzagOff ?? null}
              readOnly={readOnly}
              readOnlyNote={readOnlyNote}
              noGoal={single && !shownHasGoal}
              nutritionHref={single && first ? `/clients/${first.id}/nutrition` : null}
              weekLine={weekLine}
              trainingRest={readOnly && hersTraining}
              followsHers={followsHers}
              differs={differs}
              madeHers={willChangeHers}
              hersFailed={hersFailedShown}
              onRetryHers={shown ? () => retryHers(shown.id) : undefined}
              onGoBack={() => { setBlockedRaw(null); if (hersPlan) setInputs(inputsFromPlan(hersPlan, inputs)); setTouched(true); setMakeHers(false); }}
              onMakeHers={() => setMakeHers(true)}
              extraKcal={gramsKcal({ protein: Number(viewInputs.extra.protein) || 0, carbs: Number(viewInputs.extra.carbs) || 0, fat: Number(viewInputs.extra.fat) || 0 })}
              idle={idle}
              errorsPhone={issuesPhone?.errors ?? []}
              warningsPhone={issuesPhone?.warnings ?? []}
              belowMinimumPhone={issuesPhone?.belowMinimum ?? null}
              onExtra={(k, v) => edit((i) => ({ ...i, extra: { ...i.extra, [k]: gramsText(v) } }))}
              errors={issues?.errors ?? []}
              warnings={issues?.warnings ?? []}
              belowMinimum={issues?.belowMinimum ?? null}
              cycle={cycle}
              week={shownWeek}
              onWeek={(w) => pick({ ...picked, week: w }, false)}
            >
              {/* Phone (DS, 15b): the day strip shows each day's target; higher days are tinted; Linear has flat cells. */}
              <div className={cx(styles.dayStrip, belowMinimumOpen && styles.belowMin)} role="tablist" aria-label="Day of the week">
                {DAYS.map((d) => {
                  const row = days?.[d - 1] ?? null;
                  return (
                    <button key={d} type="button" role="tab" aria-selected={d === phoneDay} className={cx(styles.dbtn, row?.higher && viewInputs.pattern === 'zigzag' && !zigzagIsOff && !idle && styles.dbtnUp)} onClick={() => pick({ ...picked, day: d }, false)} data-testid={`strip-${d}`}>
                      <span className={styles.dn}>{dayName(d)}</span>
                      <span className={cx(styles.dv, styles.num)}>{row && !negativeDay ? groupNumber(row.kcal) : '–'}</span>
                    </button>
                  );
                })}
              </div>
              {blockedDay !== null ? (
                <p className={cx(styles.msg, styles.msgError, styles.stripErr)} aria-live="polite">{WARN}<span>{MAX_HIGHER_MSG}</span></p>
              ) : null}
              {zigzagActive && ((issuesPhone?.errors.length ?? 0) > 0 || blockedDay !== null) ? (
                <div className={cx(styles.higherList, styles.higherOn)} aria-label="Higher days">
                  {DAYS.map((d) => (
                    <label key={d} className={cx(styles.higherRow, blockedDay === d && styles.higherBlocked)}>
                      <b>{dayName(d)}</b>
                      <span className={styles.higherSwitch}>
                        <span>Higher day</span>
                        <input type="checkbox" role="switch" checked={shownHigher.includes(d)} aria-disabled={blockedDay === d || undefined} onChange={() => tapDay(d)} data-testid={`higher-row-${d}`} />
                      </span>
                      {/* eslint-disable-next-line no-restricted-syntax -- same wording as the shared bad_high_days rule (plan-day-targets.ts), shown under the refused day */}
                      {blockedDay === d ? <span className={styles.higherErr} role="alert">{WARN}<span>{MAX_HIGHER_MSG}</span></span> : null}
                    </label>
                  ))}
                </div>
              ) : null}
              <div className={styles.dayHeadPhone}>
                <b>{dayName(phoneDay)}</b>
                {zigzagActive ? (
                  <label className={styles.higherSwitch}>
                    <span>Higher day</span>
                    <input type="checkbox" role="switch" checked={shownHigher.includes(phoneDay)} onChange={() => tapDay(phoneDay)} data-testid="higher-day-switch" />
                  </label>
                ) : null}
              </div>
              <div className={styles.grid} role="grid" aria-label={`Meal plan, week ${shownWeek}`}>
                {/* Drawing v7: one outlined column per day, from 600 px up (decoration only). */}
                {DAYS.map((d) => <div key={`col-${d}`} aria-hidden="true" data-day-col className={styles.dayCol} style={{ gridColumn: `${d + 1} / ${d + 2}` }} />)}
                <div role="row" className={cx(styles.gridRow, styles.headRow)}>
                  <div />
                  {DAYS.map((d) => <div key={d} role="columnheader" className={styles.dayHead}>{dayName(d)}</div>)}
                </div>
                <div role="row" className={cx(styles.gridRow, styles.tgRowIpad)}>
                  <div role="rowheader" className={styles.totalsLabel}>Day goal</div>
                  {DAYS.map((day) => (
                    <DayTargetCell key={day} day={day} dashed={negativeDay} row={(negativeDay ? daysRaw : days)?.[day - 1] ?? null} tappable={zigzagActive} drawn={viewInputs.pattern === 'zigzag' && !zigzagIsOff && !idle} plain={readOnly && single && (hersTraining || !shownHasGoal)} onToggle={() => { tapDay(day); }} />
                  ))}
                </div>
                {/* Look 7 M10 (iPad): the card's own error and warning lines sit right under the Day target row, as drawn; the card hides its copy from 600px up. */}
                {/* The row is always there so its polite live region exists before a line is added (announced on iPad, where the card copy is hidden); empty it takes no space. */}
                <div role="row" className={styles.ipadErr} data-empty={underRow.errors.length + underRow.warnings.length === 0 ? 'true' : 'false'} data-testid="under-row-lines">
                  <div role="gridcell" aria-live="polite" className={styles.underRowCell}>
                    {underRow.errors.map((e) => <div key={e} className={styles.higherErrIpad}>{WARN}<span>{e}</span></div>)}
                    {underRow.warnings.map((w) => <div key={w} className={cx(styles.higherErrIpad, styles.warnIpad)}>{WARN}<span>{w}</span></div>)}
                  </div>
                </div>
                {blockedDay !== null ? (
                  <div role="row" className={styles.ipadErr}>
                    {/* eslint-disable-next-line no-restricted-syntax -- same drawn sentence as the phone row error (frame 18) */}
                    <div role="gridcell" className={styles.higherErrIpad}>{WARN}<span role="alert">3 higher days is the most. Tap a higher day to make it a lower day first.</span></div>
                  </div>
                ) : null}
                {MEAL_PLAN_SLOTS.map((slot) => (
                  <div key={slot} role="row" className={styles.gridRow}>
                    <div role="rowheader" className={styles.slotName}><svg viewBox="0 0 24 24" aria-hidden="true" className={cx(styles.rowIcon, styles.labIconIpad)}><path d={SLOT_ICON[slot]} /></svg>{slot}</div>
                    {DAYS.map((day) => {
                      const cell: Cell = { week: shownWeek, day, slot };
                      const here = cellItems(items, cell);
                      const on = isPicked(cell);
                      const groups = cellGroups(here);
                      return (
                        <div key={day} role="gridcell" className={cx(styles.cellWrap, day !== phoneDay && styles.otherDay)} data-cell-wrap="">
                          <button
                            type="button"
                            className={cx(styles.cell, here.length === 0 && styles.cellEmpty, on && panelOpen && styles.cellSelected, on && !panelOpen && styles.cellQuiet, swapping !== null && here.some((i) => i.key === swapping.key) && styles.cellSwap, groups.some((g) => g.options.length > 1) && styles.cellChoice)}
                            aria-pressed={on}
                            aria-label={`${dayName(day)} ${slotWord(slot)}: ${here.length === 0 ? 'Free. Add a meal' : here.map((i) => (i.kind === 'pick' ? 'Client picks' : i.name)).join(', ')}`}
                            onClick={() => pick(cell, true)}
                            data-testid={`cell-${day}-${slot}`}
                          >
                            {here.length === 0 ? (
                              <span aria-hidden="true">+</span>
                            ) : null}
                            {/* Drawing v7: from 600 px up a meal shows its kcal only (names stay in the label above and on phone). */}
                            {here.some((i) => i.kind !== 'pick') ? <span className={cx(styles.cellKcal, styles.num)} aria-hidden="true" data-testid={`cellkcal-${day}-${slot}`}>{groupNumber(cellTotals(items, cell)?.kcal ?? 0)}</span> : null}
                            {here.length === 0 ? null : (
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
                        </div>
                      );
                    })}
                  </div>
                ))}
                <div role="row" className={cx(styles.gridRow, styles.totalRow)}>
                  <div role="rowheader" className={styles.totalsLabel}><svg viewBox="0 0 24 24" aria-hidden="true" className={cx(styles.rowIcon, styles.labIconIpad)}><path d="M5 20V12M10 20V6M15 20v-8M20 20V9" /></svg>Day total</div>
                  {DAYS.map((day) => {
                    const t = dayTotals(items, shownWeek, day);
                    return (
                      <div key={day} role="gridcell" className={cx(styles.totals, !t && styles.totalsFree, day !== phoneDay && styles.otherDay)} data-testid={`total-${day}`}>
                        <span className={cx(styles.totalRoom, styles.num)} data-testid={`total-num-${day}`}>{groupNumber(t ? t.kcal : 0)}</span>
                        {t ? <span className={styles.totalNum}>{groupNumber(t.kcal)}<span className={styles.totalUnit}> kcal</span></span> : <span className={styles.totalDash} aria-hidden="true">–</span>}
                        {(() => { const m = dayTotalMark(t ? t.kcal : null, negativeDay ? null : days?.[day - 1]?.kcal ?? null, { belowMinimumOpen: issues?.belowMinimum != null }); return m ? <span className={styles.mark} data-tone={m.startsWith('Fits') ? 'ok' : 'bad'} data-testid={`mark-${day}`}>{m}</span> : null; })()}
                      </div>
                    );
                  })}
                </div>
                {diffRows.map(([k, label]) => (
                  <div key={k} role="row" className={cx(styles.gridRow, styles.diffRow)}>
                    <div role="rowheader" className={styles.diffLabel}>{label}</div>
                    {DAYS.map((day) => {
                      const goal = goalDays?.[day - 1]?.[k] ?? 0;
                      const t = dayTotals(items, shownWeek, day);
                      const d = goalDifference(t ? t[k] : 0, goal);
                      const unit = k === 'kcal' ? ' kcal' : ' g';
                      const said = d.kind === 'meets' ? `meets the goal (${groupNumber(d.amount)}${unit} off)` : `${groupNumber(d.amount)}${unit} ${d.kind} the goal`;
                      return (
                        <div key={day} role="gridcell" className={cx(styles.diff, day !== phoneDay && styles.otherDay)} data-kind={d.kind} aria-label={`${fullDay(day)} ${k === 'kcal' ? 'calories' : k}: ${said}`} data-testid={`diff-${k}-${day}`}>
                          <span className={styles.diffMark} aria-hidden="true">{DIFF_MARK[d.kind]}</span>
                          <span className={styles.num}>{groupNumber(d.amount)}{k === 'kcal' ? '' : ' g'}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {items.length === 0 && picked_clients.length < 2 ? <p className={cx(styles.hint, styles.nmCaption)} data-testid="no-meals-caption">Tap a cell to add a meal.</p> : null}
              <div className={styles.copyRow}>
                <Button variant="secondary" size="compact" className={styles.pill} onClick={() => setCopying(true)} phSafe data-testid="copy-day">Copy day</Button>
                {cycle > 1 ? (
                  <label className={styles.copyWeek}>
                    <span className={styles.label}>Copy week {shownWeek} to</span>
                    <select
                      className={cx(styles.select, styles.copyWeekBtn)}
                      value={weekAsk !== null ? String(weekAsk) : weekPending ?? ''}
                      aria-label={`Copy week ${shownWeek} to`}
                      data-testid="copy-week"
                      onKeyDown={(e) => {
                        // A key that changes the closed select's value (arrows, letters, Home, End, PageDown) only moves the choice; Enter copies.
                        if (e.key === 'Enter') { if (weekPending) { e.preventDefault(); copyWeekTo(Number(weekPending)); } }
                        else if (e.key !== ' ' && e.key !== 'Tab' && e.key !== 'Escape') { window.clearTimeout(keyTimer.current ?? undefined); keyTimer.current = window.setTimeout(() => { keyTimer.current = null; }, KEY_CHANGE_MS); }
                      }}
                      onBlur={() => { window.clearTimeout(keyTimer.current ?? undefined); keyTimer.current = null; setWeekPending(null); }}
                      onChange={(e) => {
                        const to = Number(e.target.value);
                        if (!to) return;
                        if (keyTimer.current !== null) setWeekPending(e.target.value);
                        else copyWeekTo(to);
                      }}
                    >
                      <option value="" hidden>Pick a week</option>
                      {Array.from({ length: cycle }, (_, i) => i + 1).filter((n) => n !== shownWeek).map((n) => <option key={n} value={n}>Week {n}</option>)}
                    </select>
                  </label>
                ) : null}
              </div>
            </WeeklyPlanCard>

            {!panelOpen && addedNotice ? <UndoToast key={addedNotice.id} text={addedNotice.text} onDone={addedNotice.done} onUndo={addedNotice.undo} /> : null}
            {panelOpen ? <AddPanel
              key={`${selected.week}-${selected.day}-${selected.slot}`}
              onClose={() => { setPanelOpen(false); setSwapKey(null); }}
              current={cellItems(items, selected).map((i) => ({ key: i.key, name: i.name, kcal: i.kcal }))}
              onSwapItem={(k) => setSwapKey(k)}
              onRemoveItem={(k) => { setItems((cur) => removeItem(cur, k)); setSwapKey(null); }}
              title={swapping ? `Swap ${fullDay(selected.day)} ${slotWord(selected.slot)}` : null}
              dayTitle={`${fullDay(selected.day)} ${slotWord(selected.slot)}`}
              day={selected.day}
              busyDays={DAYS.filter((day) => cellItems(items, { ...selected, day }).length > 0)}
              onCopy={onCopy}
              notice={addedNotice}
              left={leftFor(selected)}
              slot={selected.slot}
              canChoose={cellItems(items, selected).length > 0}
              swapping={swapping ? swapping.name : null}
              onAdd={onAdd}
              onCancelSwap={() => setSwapKey(null)}
              suggestions={swapping && cellItems(items, selected).length === 1 ? swapSuggestions(items, swapping.key).map((sug) => ({ item: sug.item, meta: `${groupNumber(sug.item.kcal)} kcal · ${signed(sug.delta)}` })) : []}
            /> : null}
          </div>

          </div>

          {problems.length > 0 && items.length > 0 ? <ErrorText code="meal_plan_invalid" safe>{problems[0]}</ErrorText> : null}
          {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
          {!targetsOk && !unmarkedError ? <ErrorText code="week_plan_invalid" /> : null}
          {hersUnder > 0 && first ? <p className={cx(styles.msg, styles.msgWarn)} aria-live="polite" data-testid="hers-under-minimum">{WARN}<span>{effectivePlan.pattern === 'zigzag' ? 'Lower days are' : 'A day is'} <b>{groupNumber(hersUnder)} kcal under</b> {first.firstName}’s recommended lowest of {groupNumber(hersMinimum)}. You can still save it.</span></p> : null}
          {stepError ? <p className={cx(styles.msg, styles.msgError)} aria-live="polite" data-testid="save-step-error"><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.msgIcon}><path d="M12 3.5 22 20.5H2L12 3.5zM12 10v5M12 17.6v.1" /></svg><span>{stepError}</span></p> : null}
          {willChangeHers && first && !stepError ? <p className={styles.hint} data-testid="changes-hers">{PLAN_DAY_WORDS.savingChangesHers(first.firstName, first.hers.today)}</p> : null}
          {goalSaved && shown && goalSaved.id === shown.id && goalSaved.note ? <p className={styles.savedGreen} aria-live="polite" data-testid="goal-saved">{(() => { const i = goalSaved.note.indexOf('. '); return i < 0 ? goalSaved.note : <><b>{goalSaved.note.slice(0, i + 1)}</b>{goalSaved.note.slice(i + 1)}</>; })()}</p> : null}
          <div className={styles.acts} role="group" aria-label="Meal plan actions" inert={archiving}>
            {planId !== null ? <span className={cx(styles.hint, styles.statusPhone, stepError && styles.statusSr)} data-testid="plan-status-phone">{dirty ? 'Unsaved changes' : 'All changes saved'}</span> : null}
            <Button size="compact" onClick={() => void saveAndLeave()} pending={pending} disabled={!canSave} disabledReason={saveReason ?? 'Saving'} phSafe className={styles.glowSave} data-testid="plan-save" data-assign={assignable.length > 0 ? 'true' : 'false'}>
              {pending ? 'Saving…' : saveLabel(assignable.map((c) => c.firstName || c.name))}
            </Button>
            <Button variant="secondary" size="compact" className={styles.pill} onClick={() => void cancel()} disabled={pending} phSafe data-testid="plan-discard">
              Cancel
            </Button>
            {planId !== null ? <span className={cx(styles.hint, styles.statusIpad, stepError && styles.statusSr)} data-testid="plan-status">{dirty ? 'Unsaved changes' : 'All changes saved'}</span> : null}
            {picked_clients.length === 0 ? <span className={cx(styles.hint, styles.footTemplate)} data-testid="plan-footer-template">Only for checking this plan. It never changes a client’s calories.</span> : null}
            {assignable.length > 0 ? <span className={styles.hint} data-testid="plan-footer-line">{planFooterLine({ clients: assignable.map((c) => c.firstName || c.name) })}</span> : null}
          </div>
          {planId !== null ? (
            <div className={styles.archiveRow} inert={pending || archiving}>
              <Button variant="quiet" onClick={() => setRemoving(true)} phSafe data-testid="archive-open">Archive plan</Button>
            </div>
          ) : null}
          {planId !== null && removing ? (
            <div className={styles.note} role="group" aria-label="Archive this plan" inert={pending} data-testid="archive-note">
              <strong>Archive this plan?</strong>
              <span className={styles.hint}>It leaves your library. Clients already on it keep it until it ends.</span>
              <div className={styles.acts}>
                <Button variant="secondary" size="compact" onClick={() => setRemoving(false)} disabled={archiving} phSafe>Cancel</Button>
                <Button variant="danger" size="compact" onClick={() => void archive()} pending={archiving} phSafe data-testid="archive-confirm">Archive</Button>
              </div>
            </div>
          ) : null}
        </div>
        {guard.prompt}
        {editingGoal && shown ? (
          <EditCaloriesDrawer
            clientId={shown.id}
            firstName={shown.firstName || shown.name}
            goal={shownGoal}
            protein={shown.protein}
            carbs={shown.carbs}
            fat={shown.fat}
            figures={shownFig === undefined ? undefined : shownFigures}
            figuresFailed={shownFiguresFailed}
            onRetryFigures={shown ? () => retryFigures(shown.id) : undefined}
            weekly={weeklyRow(hersPlan)}
            onSaved={(kcal) => {
              const id = shown.id;
              const who = shown.firstName || shown.name;
              const before = hersFailedShown ? null : hersPlan;
              setGoals((g) => ({ ...g, [id]: kcal }));
              // Until her weekly plan is read again nothing is claimed about it; the re-read decides which line is true.
              setGoalSaved({ id, note: goalSavedNote(kcal, who, null, null) });
              router.refresh();
              loadHersFor(id).then((out) => {
                if (!out.ok) return;
                setReloaded((r) => ({ ...r, [id]: out.client }));
                setGoalSaved({ id, note: goalSavedNote(kcal, who, before, out.client.hers.plan) });
              }, () => {});
            }}
            onClose={() => setEditingGoal(false)}
          />
        ) : null}
        {weekAsk !== null ? <CopyWeekAsk from={shownWeek} to={weekAsk} onCopy={() => setItems((cur) => copyWeek(cur, shownWeek, weekAsk))} onClose={() => setWeekAsk(null)} /> : null}
        {copying ? <CopyDialog week={shownWeek} onCopy={(fn) => setItems((cur) => fn(cur))} onClose={() => setCopying(false)} /> : null}
      </div>
    </div>
  );
}

function Line({ item }: { item: BuilderItem }) {
  // Client picks: no number (30 Dec 2026), whatever budget an older plan carried.
  if (item.kind === 'pick') return <span className={styles.pickLine}><BookIcon className={styles.pickIcon} />Client picks</span>;
  return (
    <span className={styles.item}>
      <span className={styles.itemName}>{item.name}</span>
      <span className={styles.itemSub}>{groupNumber(item.kcal)}<span className={styles.itemUnit}> kcal</span></span>
    </span>
  );
}

/**
 * How long after a key a change of the Copy week select still counts as that key's own. A timer, not two clock times: a
 * busy page delays the timer too, so the key's change always comes first and is never taken for a pick.
 */
const KEY_CHANGE_MS = 100;

function CopyWeekAsk({ from, to, onCopy, onClose }: { from: number; to: number; onCopy: () => void; onClose: () => void }) {
  // A stable object: a new one per render made the dialog move focus back to Cancel.
  const onCopyRef = useRef(onCopy);
  useEffect(() => { onCopyRef.current = onCopy; });
  const confirmBox = useMemo(() => ({ title: `Copy week ${from} to week ${to}?`, text: `This replaces the meals already in week ${to}.`, cancelLabel: 'Cancel', goLabel: 'Copy', goTestId: 'copy-confirm', onGo: () => onCopyRef.current() }), [from, to]);
  return (
    <AdaptiveDialog
      historyId="meal-plan-copy-week"
      title={`Copy week ${from} to week ${to}?`}
      onClose={onClose}
      size="medium"
      role="alertdialog"
      confirmBox={confirmBox}
    >
      {null}
    </AdaptiveDialog>
  );
}

function CopyDialog({ week, onCopy, onClose }: { week: number; onCopy: (fn: (items: BuilderItem[]) => BuilderItem[]) => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(2);
  // Look 6 (M10): this dialog copies a day only. Copying a week is the inline "Copy week 1 to" select under the grid.
  const bad = from === to;
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-copy"
      title="Copy"
      subtitle="Copying replaces what is on the day you copy to."
      onClose={onClose}
      size="medium"
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>Cancel</Button>
          <Button
            disabled={bad}
            disabledReason="Pick two different days"
            data-testid="copy-confirm"
            onClick={() => {
              onCopy((cur) => copyDay(cur, { week, day: from }, { week, day: to }));
              void ref.current?.close();
            }}
            phSafe
          >
            Copy
          </Button>
        </>
      }
    >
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
    </AdaptiveDialog>
  );
}
