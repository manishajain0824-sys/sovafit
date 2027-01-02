// "Swap today's workout" (approved swap mockup, 2026-11-29): Build my own (a blank workout, named first, in the same
// sheet: no sheet opens another) or one done before. The planned workout stays on today as "Swapped". Without a
// planned workout (a rest day's "+ Add a workout", Workouts' "+ Log a workout not on the plan") it is "Log a
// workout": the same choices, logged as an extra workout with nothing swapped.
// Past-workout picker (approved mock-up, 2026-11-30): the choices come in two groups. "From your coach": the coach's
// planned workouts as written (this week up to today and the two before), started as a fresh copy. "Repeat what you did": the
// client's own, dated, tagged "Changed" when they differed from the plan; a Changed row opens to say how, then offers
// "Do my version" or "Coach's version". A workout done exactly as planned shows only under the coach.
// Search (owner-approved, 2 Dec 2026): whenever any workout is listed, a field under the intro filters both groups live by the
// workout's name and its exercises' names (workout-picker-search.ts); Build my own always stays.
// Workout swap (head coach, 8 Dec 2026; mockup luis-dec8/swap.html): when swapping, "Your coach's picks for today" (the
// alternates the coach added for that program day) come first. With the coach's switch on, "From your program" (every
// other workout of the program) follows, with the choices above; with it off, only the coach's picks show.
// A coming rest day (`forDay`, approved 24 Dec 2026): "Log a workout"'s choices as radio rows, one picked at a time, then
// "Add Core to Sunday". Nothing starts; the workout waits on that day. A refusal shows above the button, the page stays.
import { selectionProps } from '../../theme/selection';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useKeyboardPad } from '@/components/metrics/log-metric-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { didItLabel, formatPlainDayInYear, localDateOf, planChangesLine, planChangesParts, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import { Button, Divider, ErrorText } from '@/components/ui';
import { ChevronIcon, CloseIcon } from '@/components/ui/icons';
import { SearchIcon } from '@/components/food/icons';
import { BackButton, SheetHeader } from '@/components/ui/nav-buttons';
import { PlusIcon } from '@/components/today/icons';
import { addSheetCopy, captionFor, WORKOUTS_UNREAD, type AddPick } from '@/lib/added-workouts-logic';
import { closeAsking } from '@/lib/use-discard-guard';
import { fetchPickerData, fetchProgramChoices, type PickerData } from '@/lib/workout-swap-api';
import { daySwapMessage, dayTradeOptions, dayTradeWords, swapLineHeight, swapPageDays, swapPageIntro, tradeBlock } from '@/lib/day-swap-logic';
import type { DayTrade, DayTradeResult, DayUndo } from '@/lib/day-trade';
import { useSwapWeek } from '@/lib/use-swap-week';
import { weekdayShort } from '@/lib/workouts';
import { useSwapWithoutStart } from '@/lib/swap-without-start-flag';
import { exerciseCountLabel, swapConfirmShown, swapPageFooter, swapSheetCopy, withoutAlternates, type ProgramChoice, type SwapAlternate } from '@/lib/workout-swap-logic';
import { filterPicker, noMatchLine, planExerciseNames, searchWords, workoutSearchVisible } from '@/lib/workout-picker-search';
import { changedTint, contentMaxWidth, inputFill, palette, pressedOpacity, sheetFill, smallPrimary } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { DEFAULT_ADDED_NAME, DEFAULT_UNPLANNED_NAME, NameForm, nameDirty } from './name-sheet';
import { SwapDays, useSwapDaysDrag } from './swap-days';

const PAST_FAILED = WORKOUTS_UNREAD;

type Past = { state: 'loading' } | { state: 'error' } | ({ state: 'ready' } & PickerData);
const NOTHING: PickerData = { coachFirstName: null, coach: [], repeat: [] };

const NO_DAYS: ReturnType<typeof swapPageDays> = { raised: [], pickable: [] };

/** After a swap the same button says Done; a tap this soon after it still belongs to the swap. */
const DOUBLE_TAP_MS = 600;

/** Room above the sheet, under the status bar (as the iOS page sheet it replaced). */
const TOP_GAP = 10;

/** Trading two days of the week from this page (MJ, 24 Dec 2026): the screen's trade call and its Undo (use-day-trade.ts). */
export type SwapPageTrade = Pick<DayTrade, 'a' | 'b' | 'undoing' | 'message' | 'before' | 'undo'>;
export type SwapSheetDays = {
  trade: (p: SwapPageTrade) => Promise<DayTradeResult | null>;
  undo: DayUndo | null;
  dismissUndo: () => void;
};

/** Putting a workout on a coming rest day instead of starting one (use-added-workouts.ts). */
export type SwapSheetForDay = {
  day: IsoDate;
  busy: boolean;
  /** Why the last one was refused, in the client's words. */
  error: string | null;
  onAdd: (pick: AddPick) => void;
  /** A new pick: the last refusal goes. */
  onPick: () => void;
};

export function SwapSheet({
  visible,
  plannedName,
  plannedId,
  starting,
  onBuild,
  onPast,
  onCoachPlan,
  onClose,
  swappingId = null,
  alternates = [],
  allowAll = true,
  onAlternate,
  onProgram,
  dayTrade,
  chosenName = null,
  swaps = 0,
  pickUndo = null,
  forDay = null,
}: {
  visible: boolean;
  /** Today's planned workout being swapped, or null when nothing is planned (Log a workout: no swap). */
  plannedName: string | null;
  /** That planned workout's id (left out of "From your coach"), or null. */
  plannedId: string | null;
  /**
   * 'unplanned' while a built workout starts, `past:<logId>` while a past one does, `coach:<workoutId>` while a coach's
   * one does (useStartWorkout's starting).
   */
  starting: string | null;
  onBuild: (name: string) => void;
  onPast: (logId: string) => void;
  onCoachPlan: (plan: WorkoutDoc) => void;
  onClose: () => void;
  /** The planned workout being swapped (its program gives "From your program"), or null. */
  swappingId?: string | null;
  /** The coach's alternates for that day: "Your coach's picks for today", first. */
  alternates?: readonly SwapAlternate[];
  /** The coach's switch: on, every choice; off, only the coach's picks (swapping only). */
  allowAll?: boolean;
  onAlternate?: (id: string) => void;
  /** A workout from "From your program" (the client's own copy of it). */
  onProgram?: (id: string) => void;
  dayTrade: SwapSheetDays;
  /** The workout chosen to do instead of the planned one, once one is: today's workout by name. */
  chosenName?: string | null;
  /** Swaps made since the page opened (days or workouts, Undo not counted): after the first, the button is Done. */
  swaps?: number;
  /** The Undo of the last chosen workout, while it can be undone. */
  pickUndo?: { name: string; undo: () => void; dismiss: () => void } | null;
  /** A coming rest day: the pick is put on it. Null: as always. */
  forDay?: SwapSheetForDay | null;
}) {
  const { text, space, radius, colors, lift, caret } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [step, setStep] = useState<'choose' | 'name'>('choose');
  const defaultName = forDay ? DEFAULT_ADDED_NAME : DEFAULT_UNPLANNED_NAME;
  const [draft, setDraft] = useState(defaultName);
  // The row picked for a coming day.
  const [addPick, setAddPick] = useState<AddPick | null>(null);
  const [past, setPast] = useState<Past>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [program, setProgram] = useState<ProgramChoice[]>([]);
  // The tallest the line under the button has been since the page opened (long names, large text): it never shrinks.
  const [tallestLine, setTallestLine] = useState(0);
  useEffect(() => setTallestLine(0), [visible, window.fontScale]);
  // Tapping a pick or a program workout selects it; "Swap to X" confirms (mockup).
  // "Swap for a workout you did before" sits behind a ⋯ while swapping (Luis #51).
  const [moreOpen, setMoreOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selected, setSelected] = useState<{ kind: 'alternate' | 'program' | 'coach'; id: string; name: string; plan?: WorkoutDoc } | { kind: 'day'; day: IsoDate } | null>(null);
  // A swap was made: nothing is picked any more.
  useEffect(() => setSelected(null), [swaps]);
  // Swapping with the switch off: only the coach's picks, nothing else is read.
  const picksOnly = plannedName !== null && !allowAll;

  // The search field (and the Swap button) stay above the keyboard: the page sheet starts below the top of the screen,
  // so pad by what the keyboard covers (as the metric sheets) and scroll the field into view once it is up.
  const keyboardPad = useKeyboardPad(visible);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const nameScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const searchY = useRef(0);
  // The name step at large text: the box at the top and as much of the button as fits. Never further: iOS scrolls back to
  // a box that is cut, and then the button is behind the keyboard. A short form stops at its end by itself.
  const nameY = useRef(0);
  const showName = useCallback((animated: boolean) => nameScroll.current?.scrollTo({ y: Math.max(0, nameY.current - space[2]), animated }), []);
  useEffect(() => {
    if (keyboardPad <= 0 || step !== 'name') return;
    // Again once the keyboard is up: iOS moved the page for the box alone.
    const t = setTimeout(() => showName(true), 250);
    return () => clearTimeout(t);
  }, [keyboardPad, step, showName]);
  useEffect(() => {
    if (keyboardPad <= 0) return;
    const t = setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, searchY.current - space[3]), animated: true }), 250);
    return () => clearTimeout(t);
  }, [keyboardPad]);

  useEffect(() => {
    if (!visible) return;
    setStep('choose');
    setDraft(defaultName);
    setAddPick(null);
    setOpenId(null);
    setQuery('');
    setSelected(null);
    setMoreOpen(false);
    setHistoryOpen(false);
    setProgram([]);
    setPast({ state: 'loading' });
  }, [visible]);

  // The coming days (Luis #49), and which of them may trade places: hold one and drag it onto another.
  const week = useSwapWeek({ on: visible && plannedName !== null, allowSwap: allowAll });
  const { ctx } = week;
  const { raised, pickable } = useMemo(() => (ctx ? swapPageDays(ctx) : NO_DAYS), [ctx]);
  const canTrade = (a: IsoDate, b: IsoDate) => ctx !== null && raised.includes(a) && raised.includes(b) && tradeBlock(a, b, ctx) === null;
  // One trade at a time. The page stays open after it, so more can be swapped or the last one undone.
  const [trading, setTrading] = useState(false);
  const tradingRef = useRef(false);
  const [dayError, setDayError] = useState<string | null>(null);
  // A trade got no answer and the days couldn't be read: today's workout may be another one, so none is picked for it.
  const [daysUnknown, setDaysUnknown] = useState(false);
  // Counts the page's openings, so an answer that comes after it was closed doesn't close (or write on) the next one.
  const opening = useRef(0);
  const isOpen = useRef(visible);
  isOpen.current = visible;
  useEffect(() => {
    if (!visible) return;
    opening.current++;
    tradingRef.current = false;
    setTrading(false);
    setDayError(null);
    setDaysUnknown(false);
  }, [visible]);

  async function tradeDays(a: IsoDate, b: IsoDate, { undo = null, atOnce = true }: { undo?: DayUndo | null; atOnce?: boolean } = {}) {
    if (tradingRef.current || starting !== null || (!undo && !canTrade(a, b))) return;
    const mine = opening.current;
    const here = () => isOpen.current && opening.current === mine;
    tradingRef.current = true;
    setTrading(true);
    setDayError(null);
    pickUndo?.dismiss();
    const before = week.rows ?? [];
    const message = daySwapMessage(a, b, before, weekdayShort);
    week.hold();
    // Dropped rows trade places as the finger lifts, and a refusal puts them back; a tapped day waits for the answer.
    // An Undo that only has a pick left to store leaves them: they are back already.
    if (atOnce && !undo?.daysBack) week.move(a, b);
    const result = await dayTrade.trade({ a, b, undoing: undo !== null, message, before, undo });
    const traded = result !== null && (result.ok || result.days === 'traded');
    if (opening.current === mine && !undo?.daysBack && atOnce !== traded) week.move(a, b);
    if (result && !result.ok) {
      if (here()) setDayError(result.message);
      else Alert.alert(result.message);
    }
    if (opening.current !== mine) return;
    tradingRef.current = false;
    setTrading(false);
    // The server's days are the truth after every answer, today's date with them. With none, they were just asked for in
    // vain, and the next try asks again before it trades.
    const unknown = result !== null && !result.ok && result.days === 'unknown';
    setDaysUnknown(unknown);
    if (unknown) return;
    week.reload();
  }
  const inSight = useRef<ComponentRef<typeof View>>(null);
  const dayDrag = useSwapDaysDrag({
    open: visible,
    days: week.days,
    bounds: inSight,
    canLift: (d) => !tradingRef.current && starting === null && raised.includes(d),
    canDrop: canTrade,
    // One selection on the page: the day in the hand.
    onLift: () => setSelected(null),
    onTrade: (a, b) => void tradeDays(a, b),
    checkOn: ctx,
  });

  const swappedAt = useRef(0);
  useLayoutEffect(() => {
    if (swaps > 0) swappedAt.current = Date.now();
  }, [swaps]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    if (picksOnly) {
      setPast({ state: 'ready', ...NOTHING });
      return;
    }
    // Read again after a swap: the choices on the page stay until the new ones are here.
    setPast((p) => (p.state === 'ready' ? p : { state: 'loading' }));
    void fetchPickerData(plannedId).then(
      (data) => alive && setPast({ state: 'ready', ...data }),
      () => alive && setPast({ state: 'error' }),
    );
    // Best effort: without it the coach's planned workouts show as before. The workout chosen now is left out.
    if (swappingId) {
      void fetchProgramChoices(swappingId).then(
        (rows) => alive && setProgram(rows.filter((r) => r.id !== plannedId)),
        () => undefined,
      );
    }
    return () => {
      alive = false;
    };
  }, [visible, attempt, plannedId, picksOnly, swappingId]);

  const dirty = step === 'name' && nameDirty(draft, defaultName);
  const close = () => closeAsking(dirty, onClose);
  const now = new Date().toISOString();
  const withoutStart = useSwapWithoutStart();
  // Today's workout now: the one chosen instead, else the planned one, which a trade may just have changed.
  // One the client added to today moves with its day, but is not what the page swaps.
  const allToday = (week.rows ?? []).filter((r) => r.scheduledOn === week.today);
  const onToday = allToday.filter((r) => !r.added);
  const target = onToday.find((r) => r.id === swappingId) ?? null;
  const todayName = target || !week.rows ? (chosenName ?? target?.name ?? plannedName) : (onToday[0]?.name ?? plannedName);
  // Today's row says the workout chosen instead, as its card does.
  const shownDays =
    target && chosenName
      ? week.days.map((d) => (d.date === week.today ? { ...d, names: allToday.map((r) => (r.id === target.id ? chosenName : r.name)) } : d))
      : week.days;
  // Today became a rest day: there is no workout to do another one instead of.
  const restToday = plannedName !== null && week.rows !== null && onToday.length === 0;
  // Nothing may be picked while a swap is on its way, or until the screen knows today's new workout.
  const locked = starting !== null || trading || daysUnknown || forDay?.busy === true || (plannedName !== null && week.rows !== null && target === null);
  const copy = swapSheetCopy(plannedName === null ? null : todayName, withoutStart);
  const dayCopy = forDay ? addSheetCopy(forDay.day) : null;
  const intro = dayCopy ? dayCopy.intro : picksOnly ? `Your coach added these for today. Pick one to do instead of ${todayName}.` : raised.length > 0 ? swapPageIntro(restToday ? null : todayName) : copy.intro;
  const searchable = past.state === 'ready' && workoutSearchVisible(past.coach.length + past.repeat.length);
  // The query only counts while its field shows (a reload to 8 or fewer workouts drops it).
  const q = searchable ? query : '';
  const shown = useMemo(
    () =>
      past.state === 'ready'
        ? filterPicker(
            past,
            q,
            (c) => ({ name: c.plan.name, exercises: planExerciseNames(c.plan) }),
            (r) => ({ name: r.name, exercises: r.exerciseNames }),
          )
        : { coach: [], repeat: [] },
    [past, q],
  );
  const noMatch = past.state === 'ready' && searchWords(q).length > 0 && shown.coach.length === 0 && shown.repeat.length === 0;
  // Screen readers hear once when a search starts finding nothing, not per letter. Announced here on both platforms,
  // so the empty state has no live region (Android would read it twice).
  useEffect(() => {
    if (noMatch) AccessibilityInfo.announceForAccessibility(noMatchLine(q));
  }, [noMatch]);
  const rowPadding = { borderRadius: radius.input, paddingHorizontal: space[3], paddingVertical: space[2.5], gap: space[2] };
  const swapping = plannedName !== null;
  const picks = swapping && !restToday ? alternates : [];
  // "From your program" stands in for "From your coach" when the planned workout is from a program.
  const programShown = swapping && !picksOnly && !restToday ? withoutAlternates(program, picks).filter((w) => w.id !== plannedId) : [];
  // Past workouts (the client's own) stay behind the ⋯ until asked for, when swapping a planned workout (Luis #51).
  const historyHidden = swapping && !picksOnly && !historyOpen;
  const repeatShown = historyHidden ? [] : shown.repeat;
  // A day picked before a refresh ruled it out is no longer picked.
  const chosen = selected?.kind === 'day' && !pickable.includes(selected.day) ? null : selected;
  const pickedDay = chosen?.kind === 'day' ? chosen.day : null;
  const dayWords = pickedDay && ctx && week.rows ? dayTradeWords(pickedDay, ctx.today, week.rows, weekdayShort) : null;
  // Only the last swap can be undone, a day trade or a chosen workout.
  const lastUndo = dayTrade.undo
    ? {
        message: dayTrade.undo.message,
        label: 'Undo day swap',
        undo: () => dayTrade.undo && void tradeDays(dayTrade.undo.a, dayTrade.undo.b, { undo: dayTrade.undo }),
        dismiss: dayTrade.dismissUndo,
      }
    : pickUndo
      ? { message: `Swapped to ${pickUndo.name}`, label: 'Undo swap', undo: pickUndo.undo, dismiss: pickUndo.dismiss }
      : null;
  // A new pick ends the last swap's Undo.
  const pickWorkout = (s: NonNullable<typeof selected>) => {
    setSelected(s);
    setDayError(null);
    lastUndo?.dismiss();
  };
  const footer = swapPageFooter({
    day: dayWords,
    workout: chosen && chosen.kind !== 'day' ? chosen.name : null,
    swaps,
    daysOffered: raised.length > 0,
    withoutStart,
  });
  const confirm = () => {
    // The second tap of a double tap on "Swap with Sun" lands on Done: it must not close the page.
    if (footer.done) return Date.now() - swappedAt.current < DOUBLE_TAP_MS ? undefined : close();
    if (!chosen) return;
    if (chosen.kind === 'day') {
      if (ctx) void tradeDays(ctx.today, chosen.day, { atOnce: false });
    } else if (chosen.kind === 'alternate') onAlternate?.(chosen.id);
    else if (chosen.kind === 'coach') {
      if (chosen.plan) onCoachPlan(chosen.plan);
    } else onProgram?.(chosen.id);
  };
  // At large text the title and its X stay above the scrolling page, in the same place.
  const headerStays = window.fontScale > 1.3;
  const header = <SheetHeader title={dayCopy ? dayCopy.title : copy.title} closeTestID="swap-close" onClose={close} />;
  // Build my own: first when logging a workout, last (under Other options) when swapping.
  const buildOwn = (
            <Pressable
              testID="swap-build-own"
              onPress={() => setStep('name')}
              accessibilityRole="button"
              accessibilityLabel="Build my own"
              accessibilityHint={dayCopy ? dayCopy.ownHint : 'Add exercises as you go'}
              style={({ pressed }) => [styles.option, styles.row, { borderRadius: radius.button, padding: space[3], gap: space[3] }, lift(), pressed && styles.pressed]}
            >
              <View style={[styles.optionIcon, { borderRadius: radius.input }]}>
                <PlusIcon color={colors.copperText} />
              </View>
              <View style={styles.flex}>
                <Text style={text('sectionHeading')}>Build my own</Text>
                <Text style={[text('caption'), styles.muted]}>{dayCopy ? dayCopy.ownHint : 'Add exercises as you go'}</Text>
              </View>
              <ChevronIcon size={18} />
            </Pressable>
  );
  const groupHeader = (id: string, title: string) => (
    <Text testID={id} style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
      {title}
    </Text>
  );
  const choiceRow = (key: string, testID: string, title: string, caption: string, on: boolean, onPress: () => void, changed = false) => (
    <Pressable
      key={key}
      testID={testID}
      onPress={onPress}
      disabled={locked}
      accessibilityRole="radio"
      accessibilityLabel={`${title}, ${changed ? 'changed from your coach’s plan, ' : ''}${caption}`}
      accessibilityState={{ selected: on, checked: on, disabled: locked }}
      style={({ pressed }) => [styles.past, styles.row, rowPadding, lift(), on && styles.selectedRow, pressed && styles.pressed]}
    >
      <View style={[styles.flex, { gap: 2 }]}>
        <View style={[styles.row, styles.wrap, { gap: space[2] }]}>
          <Text style={[text('body'), styles.bold, styles.shrink]} numberOfLines={2}>
            {title}
          </Text>
          {changed ? (
            <Text style={styles.changed} maxFontSizeMultiplier={1.3}>
              Changed
            </Text>
          ) : null}
        </View>
        <Text style={[text('caption'), styles.muted]} numberOfLines={1}>
          {caption}
        </Text>
      </View>
      <View style={[styles.radio, on && styles.radioOn]} />
    </Pressable>
  );

  // For a coming day every choice is a radio row, a workout done before included (as the client did it).
  const dayRow = (testID: string, pick: AddPick, caption: string, changed = false) =>
    choiceRow(
      `${pick.kind}:${pick.sourceId}`,
      testID,
      pick.name,
      caption,
      addPick?.kind === pick.kind && addPick.sourceId === pick.sourceId,
      () => {
        setAddPick(pick);
        forDay?.onPick();
      },
      changed,
    );
  const addError = forDay?.error ? (
    <ErrorText testID="added-error" code="added_workout_save_failed">
      {forDay.error}
    </ErrorText>
  ) : null;

  return (
    // The shared BottomSheet, not the iOS page sheet: the system's own swipe-to-close takes a downward drag away from the
    // app once scrolling is off (the recipe slider, #672), so a lifted day would be lost. Here the swipe is ours, from the
    // strip at the top, and it is off while a day is lifted or a typed name would be lost.
    <BottomSheet
      visible={visible}
      onClose={close}
      dragToDismiss={dirty || dayDrag.lifted ? false : 'handle'}
      sheetStyle={[styles.sheet, { height: window.height - insets.top - TOP_GAP, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]}
    >
        <View style={[styles.flex, { paddingBottom: keyboardPad }]}>
        {step === 'name' ? (
          <View style={styles.flex}>
            <View style={[styles.column, { paddingHorizontal: space[4], paddingTop: space[4] }]}>
              <View style={[styles.row, { gap: space[2] }]}>
                <BackButton testID="swap-back" accessibilityLabel={copy.back} onPress={() => setStep('choose')} />
                <View style={styles.flex}>
                  <SheetHeader title="Build my own" closeTestID="swap-close" onClose={close} />
                </View>
              </View>
            </View>
            {/* Large text with the keyboard up is taller than the sheet: it scrolls, and opens at the name and its button. */}
            <ScrollView
              ref={nameScroll}
              testID="swap-name-scroll"
              contentContainerStyle={[styles.column, { padding: space[4], gap: space[4] }]}
              keyboardShouldPersistTaps="handled"
              onLayout={() => { if (keyboardPad > 0) showName(false); }}
            >
              {forDay && dayCopy ? (
                <>
                  <NameForm
                    draft={draft}
                    onChange={(name) => {
                      setDraft(name);
                      forDay.onPick();
                    }}
                    busy={forDay.busy}
                    onStart={(name) => forDay.onAdd({ day: forDay.day, kind: 'blank', sourceId: null, name })}
                    intro={dayCopy.ownIntro}
                    button={dayCopy.ownButton}
                    fallback={DEFAULT_ADDED_NAME}
                    onFieldTop={(y) => { nameY.current = y; }}
                  />
                  {addError}
                </>
              ) : (
                <NameForm draft={draft} onChange={setDraft} busy={starting === 'unplanned'} onStart={onBuild} onFieldTop={(y) => { nameY.current = y; }} />
              )}
            </ScrollView>
          </View>
        ) : (
          <>
          {headerStays ? <View style={[styles.column, { paddingHorizontal: space[4], paddingTop: space[4], paddingBottom: space[3] }]}>{header}</View> : null}
          <View ref={inSight} collapsable={false} style={styles.flex}>
          <ScrollView
            ref={scrollRef}
            scrollEnabled={!dayDrag.lifted}
            contentContainerStyle={[styles.column, { padding: space[4], gap: space[3] }, headerStays && { paddingTop: 0 }]}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            testID="swap-sheet"
          >
            {headerStays ? null : header}
            <Text style={[text('body'), styles.muted]}>{intro}</Text>
            {week.days.length > 0 ? (
              <View testID="swap-calendar" style={[{ gap: space[1] }, styles.calendar]}>
                {groupHeader('swap-calendar-header', 'Your coming days')}
                <SwapDays
                  days={shownDays}
                  raised={raised}
                  pickable={pickable}
                  picked={pickedDay}
                  busy={trading || starting !== null}
                  drag={dayDrag}
                  swapped={swaps > 0}
                  actions={(d) => (ctx ? dayTradeOptions(d, ctx, weekdayShort) : [])}
                  onPick={(day) => pickWorkout({ kind: 'day', day })}
                  onTrade={(a, b) => void tradeDays(a, b)}
                />
              </View>
            ) : null}
            {picks.length > 0 ? groupHeader('picker-picks-header', 'Your coach’s picks for today') : null}
            {picks.map((a) =>
              choiceRow(a.id, `picker-alt-${a.id}`, a.name, exerciseCountLabel(a.exerciseCount), chosen?.kind === 'alternate' && chosen.id === a.id, () =>
                pickWorkout({ kind: 'alternate', id: a.id, name: a.name }),
              ),
            )}
            {programShown.length > 0 ? groupHeader('picker-program-header', 'From your program') : null}
            {programShown.map((w) =>
              choiceRow(w.id, `picker-program-${w.id}`, w.name, `Day ${w.day} · ${exerciseCountLabel(w.exerciseCount)}`, chosen?.kind === 'program' && chosen.id === w.id, () =>
                pickWorkout({ kind: 'program', id: w.id, name: w.name }),
              ),
            )}
            {swapping && !picksOnly && !restToday ? (
              <View style={[styles.row, { marginTop: space[2] }]}>
                <View style={styles.flex}>{groupHeader('picker-other-header', 'Other options')}</View>
                {past.state === 'ready' && past.repeat.length > 0 && historyHidden ? (
                  <Pressable
                    testID="swap-more"
                    onPress={() => setMoreOpen((o) => !o)}
                    accessibilityRole="button"
                    accessibilityLabel="More options"
                    accessibilityState={{ expanded: moreOpen }}
                    hitSlop={4}
                    style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                  >
                    <Text style={[text('sectionHeading'), styles.moreDots]} accessibilityElementsHidden importantForAccessibility="no">
                      •••
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {moreOpen && historyHidden && !restToday ? (
              <Pressable
                testID="swap-history-option"
                onPress={() => {
                  setHistoryOpen(true);
                  setMoreOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Swap for a workout you did before"
                style={({ pressed }) => [styles.past, styles.row, rowPadding, lift(), pressed && styles.pressed]}
              >
                <Text style={[text('body'), styles.bold, styles.flex]}>Swap for a workout you did before</Text>
                <ChevronIcon size={18} />
              </Pressable>
            ) : null}
            {searchable && !restToday ? (
              <View
                style={[styles.search, { borderRadius: radius.input, paddingLeft: space[3], gap: space[2] }]}
                onLayout={(e) => {
                  searchY.current = e.nativeEvent.layout.y;
                }}
              >
                <SearchIcon />
                <TextInput
                  selectionColor={caret}
                  {...selectionProps}
                  testID="picker-search"
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search workouts or exercises"
                  placeholderTextColor={palette.text2}
                  accessibilityRole="search"
                  accessibilityLabel="Search workouts or exercises"
                  accessibilityHint="Filters the workouts below as you type"
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="search"
                  clearButtonMode="never"
                  style={[text('body'), styles.searchInput, styles.flex]}
                />
                {query !== '' ? (
                  <Pressable
                    testID="picker-search-clear"
                    onPress={() => setQuery('')}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    hitSlop={4}
                    style={({ pressed }) => [styles.clear, pressed && styles.pressed]}
                  >
                    <CloseIcon size={14} color={palette.text2} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {swapping ? null : buildOwn}

            {past.state === 'loading' ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading workouts" /> : null}
            {past.state === 'error' ? (
              <View style={{ gap: space[2] }}>
                <ErrorText code="swap_past_load_failed">{PAST_FAILED}</ErrorText>
                <Button variant="secondary" title="Try again" onPress={() => setAttempt((a) => a + 1)} />
              </View>
            ) : null}
            {past.state === 'ready' && !picksOnly && !restToday && programShown.length === 0 && past.coach.length === 0 && past.repeat.length === 0 ? (
              <Text testID="swap-past-empty" style={[text('body'), styles.muted]}>
                No workouts yet. Build your own instead.
              </Text>
            ) : null}
            {noMatch && !restToday ? (
              <View testID="picker-search-empty" style={{ gap: space[1], paddingVertical: space[2] }}>
                <Text style={[text('body'), styles.bold]}>{noMatchLine(query)}</Text>
                <Text style={[text('caption'), styles.muted]}>Try another word, or tap Build my own to start from scratch.</Text>
              </View>
            ) : null}
            {past.state === 'ready' && !restToday && programShown.length === 0 && shown.coach.length > 0 ? (
              <Text testID="picker-coach-header" style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
                Your program
              </Text>
            ) : null}
            {past.state === 'ready' && !restToday && programShown.length === 0
              ? shown.coach.map((c) => {
                  if (forDay) return dayRow(`picker-coach-${c.plan.id}`, { day: forDay.day, kind: 'coach', sourceId: c.plan.id, name: c.plan.name }, exerciseCountLabel(c.exerciseCount));
                  const busy = starting === `coach:${c.plan.id}`;
                  const coach = past.coachFirstName ? `Coach ${past.coachFirstName}` : 'Your coach';
                  const count = `${c.exerciseCount} ${c.exerciseCount === 1 ? 'exercise' : 'exercises'}`;
                  return (
                    <Pressable
                      key={c.plan.id}
                      testID={`picker-coach-${c.plan.id}`}
                      onPress={() => (swapping ? pickWorkout({ kind: 'coach', id: c.plan.id, name: c.plan.name, plan: c.plan }) : onCoachPlan(c.plan))}
                      disabled={locked}
                      accessibilityRole="button"
                      accessibilityLabel={`${c.plan.name}, ${coach}, ${count}, ${c.when}`}
                      accessibilityHint={swapping ? 'Selects your coach’s workout' : 'Starts your coach’s workout as written'}
                      accessibilityState={{ busy, disabled: locked, selected: swapping && chosen?.kind === 'coach' && chosen.id === c.plan.id }}
                      style={({ pressed }) => [styles.past, styles.row, rowPadding, lift(), swapping && chosen?.kind === 'coach' && chosen.id === c.plan.id && styles.selectedRow, pressed && styles.pressed]}
                    >
                      <View style={[styles.flex, { gap: 2 }]}>
                        <Text style={[text('body'), styles.bold]} numberOfLines={2}>
                          {c.plan.name}
                        </Text>
                        <View style={[styles.row, { gap: 6 }]}>
                          {past.coachFirstName ? (
                            <View style={styles.avatar} accessible={false} importantForAccessibility="no-hide-descendants">
                              <Text style={styles.avatarText} maxFontSizeMultiplier={1.3} accessibilityElementsHidden>
                                {past.coachFirstName.charAt(0).toUpperCase()}
                              </Text>
                            </View>
                          ) : null}
                          <Text style={[text('caption'), styles.muted, styles.flex]} numberOfLines={1}>
                            {coach} · {count}
                          </Text>
                        </View>
                      </View>
                      {busy ? <ActivityIndicator color={palette.ink} /> : <Text style={[text('caption'), styles.muted]}>{c.when}</Text>}
                    </Pressable>
                  );
                })
              : null}
            {past.state === 'ready' && !restToday && repeatShown.length > 0 ? (
              <Text testID="picker-repeat-header" style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
                Repeat what you did
              </Text>
            ) : null}
            {past.state === 'ready' && !restToday
              ? repeatShown.map((p) => {
                  const when = didItLabel(p.finishedAt, now);
                  const busy = starting === `past:${p.logId}`;
                  const changed = p.changes !== null && p.plan !== null;
                  if (forDay) {
                    const did = formatPlainDayInYear(localDateOf(p.finishedAt), localDateOf(now));
                    const caption = p.exerciseNames.length > 0 ? `${did} · ${exerciseCountLabel(p.exerciseNames.length)}` : did;
                    return dayRow(`swap-past-${p.logId}`, { day: forDay.day, kind: 'past', sourceId: p.logId, name: p.name }, caption, changed);
                  }
                  const open = changed && openId === p.logId;
                  const head = (
                    <>
                      <View style={[styles.flex, { gap: 2 }]}>
                        <View style={[styles.row, styles.wrap, { gap: space[2] }]}>
                          <Text style={[text('body'), styles.bold, styles.shrink]} numberOfLines={2}>
                            {p.name}
                          </Text>
                          {changed ? (
                            <Text testID={`picker-changed-${p.logId}`} style={styles.changed} maxFontSizeMultiplier={1.3}>
                              Changed
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[text('caption'), styles.muted]}>{when}</Text>
                      </View>
                      {busy ? <ActivityIndicator color={palette.ink} /> : changed ? <ChevronIcon size={18} direction={open ? 'up' : 'down'} /> : null}
                    </>
                  );
                  if (!changed) {
                    return (
                      <Pressable
                        key={p.logId}
                        testID={`swap-past-${p.logId}`}
                        onPress={() => onPast(p.logId)}
                        disabled={locked}
                        accessibilityRole="button"
                        accessibilityLabel={`${p.name}, ${when}`}
                        accessibilityHint="Starts this workout with your own weights"
                        accessibilityState={{ busy, disabled: locked }}
                        style={({ pressed }) => [styles.past, styles.row, rowPadding, lift(), pressed && styles.pressed]}
                      >
                        {head}
                      </Pressable>
                    );
                  }
                  const line = planChangesLine(p.changes!);
                  return (
                    <View key={p.logId} style={[styles.past, rowPadding, styles.openRow, lift(), open && styles.openRowOn, { gap: space[2.5] }]}>
                      <Pressable
                        testID={`swap-past-${p.logId}`}
                        onPress={() => setOpenId(open ? null : p.logId)}
                        accessibilityRole="button"
                        accessibilityLabel={`${p.name}, changed from your coach’s plan, ${when}`}
                        accessibilityHint={open ? 'Hides what changed' : 'Shows what changed'}
                        accessibilityState={{ expanded: open, busy }}
                        style={({ pressed }) => [styles.row, { gap: space[2] }, pressed && styles.pressed]}
                      >
                        {head}
                      </Pressable>
                      {open ? (
                        <>
                          <Text
                            testID={`picker-diff-${p.logId}`}
                            accessibilityLabel={line}
                            style={[text('caption'), styles.diff, { borderRadius: radius.input, padding: space[2] }]}
                          >
                            {planChangesParts(p.changes!).map((part, i) => (
                              <Text key={i}>
                                {i > 0 ? ' · ' : ''}
                                <Text style={styles.bold}>{part.strong}</Text>
                                {part.text}
                              </Text>
                            ))}
                          </Text>
                          {/* Two equal pills on one line (device review: the shared Button wrapped one label on iPhone 17 and
                              both on SE): 12 pt side padding as in the mock-up, the label shrinking a little rather than wrapping. */}
                          <View style={[styles.row, { gap: space[2] }]}>
                            {(
                              [
                                { id: `picker-mine-${p.logId}`, title: 'Do my version', primary: true, on: () => onPast(p.logId), busy },
                                {
                                  id: `picker-coach-version-${p.logId}`,
                                  title: 'Coach’s version',
                                  primary: false,
                                  on: () => onCoachPlan(p.plan!),
                                  busy: starting === `coach:${p.plan!.id}`,
                                },
                              ] as const
                            ).map((b) => (
                              <Pressable
                                key={b.id}
                                testID={b.id}
                                onPress={b.on}
                                disabled={locked}
                                accessibilityRole="button"
                                accessibilityLabel={b.title}
                                accessibilityState={{ busy: b.busy, disabled: locked }}
                                style={({ pressed }) => [
                                  styles.choice,
                                  { borderRadius: radius.pill },
                                  b.primary ? styles.choicePrimary : styles.choiceSecondary,
                                  locked && !b.busy && styles.choiceOff,
                                  pressed && styles.pressed,
                                ]}
                              >
                                {b.busy ? (
                                  <ActivityIndicator color={b.primary ? palette.onPrimary : palette.ink} />
                                ) : (
                                  <Text
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                    minimumFontScale={0.85}
                                    style={[text('button'), styles.choiceLabel, { color: b.primary ? palette.onPrimary : palette.text }]}
                                  >
                                    {b.title}
                                  </Text>
                                )}
                              </Pressable>
                            ))}
                          </View>
                        </>
                      ) : null}
                    </View>
                  );
                })
              : null}
            {swapping && !picksOnly && !restToday ? buildOwn : null}
          </ScrollView>
          </View>
          </>
        )}
        {step === 'choose' && swapping && (swapConfirmShown({ swapping, picks: picks.length, program: programShown.length, coachRows: past.state === 'ready' && programShown.length === 0 ? shown.coach.length : 0 }) || raised.length > 0 || swaps > 0) ? (
          <View style={[styles.column, styles.footer, { paddingHorizontal: space[4], paddingTop: space[3], gap: space[2] }]}>
            <Divider edge="top" />
            {dayError ? (
              <ErrorText testID="swap-day-error" code="swap_save_failed">
                {dayError}
              </ErrorText>
            ) : null}
            <Button
              testID="swap-confirm"
              title={footer.button}
              disabled={!footer.enabled || (footer.done ? false : chosen?.kind === 'day' ? starting !== null || trading : locked)}
              busy={chosen !== null && (chosen.kind === 'day' ? trading : starting === `${chosen.kind === 'alternate' ? 'alternate' : 'coach'}:${chosen.id}`)}
              onPress={confirm}
            />
            {/* One room for the sentence and the Undo line, so the button above never moves between them. */}
            <View
              testID="swap-footer-line"
              style={{ minHeight: Math.max(swapLineHeight(window.fontScale), tallestLine) }}
              onLayout={(e) => {
                const { height } = e.nativeEvent.layout;
                setTallestLine((was) => Math.max(was, height));
              }}
            >
              {footer.done && lastUndo ? (
                // The Undo tap area is 44 pt around a 30 pt pill; the margins fit it in the room of two lines of words.
                // Large text: the words wrap, and Undo goes under them when there is no room beside.
                <View testID="swap-undo-line" style={[styles.undoLine, window.fontScale <= 1.3 && { marginVertical: -4, flexWrap: 'nowrap' }]}>
                  <Text testID="swap-undo-message" numberOfLines={2} style={[styles.undoWords, styles.bold]}>
                    {lastUndo.message}
                  </Text>
                  <Pressable testID="swap-undo" onPress={lastUndo.undo} accessibilityRole="button" accessibilityLabel={lastUndo.label} style={styles.undoTap}>
                    {({ pressed }) => (
                      <View style={[styles.undoPill, pressed && styles.pressed]}>
                        <Text style={[styles.undoWords, styles.bold]}>Undo</Text>
                      </View>
                    )}
                  </Pressable>
                </View>
              ) : (
                <Text testID="swap-coach-sees" style={[text('caption'), styles.muted, styles.center]}>
                  {footer.line}
                </Text>
              )}
            </View>
          </View>
        ) : null}
        {step === 'choose' && forDay && dayCopy ? (
          <View style={[styles.column, styles.footer, { paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[3], gap: space[2] }]}>
            <Divider edge="top" />
            {addError}
            <Button
              testID="added-confirm"
              title={addPick ? captionFor(addPick.name, forDay.day) : dayCopy.pickFirst}
              disabled={addPick === null}
              busy={forDay.busy}
              onPress={() => addPick && forDay.onAdd(addPick)}
            />
          </View>
        ) : null}
        </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: sheetFill, overflow: 'hidden' },
  // A lifted day is drawn over the choices below it.
  calendar: { zIndex: 1 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  muted: { color: palette.text2 },
  center: { textAlign: 'center' },
  undoLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 10 },
  undoWords: { flexShrink: 1, fontSize: 14, lineHeight: 18, color: palette.text },
  undoTap: { minHeight: tapTarget.min, minWidth: tapTarget.min, justifyContent: 'center' },
  undoPill: { minHeight: 30, paddingHorizontal: 13, borderRadius: 15, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingBottom: 4, backgroundColor: sheetFill },
  selectedRow: { borderWidth: 1.5, borderColor: palette.primary },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: palette.text2 },
  radioOn: { borderWidth: 6, borderColor: palette.primary },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  pressed: { opacity: pressedOpacity },
  overline: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2 },
  option: { minHeight: 64, backgroundColor: palette.card },
  optionIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  past: { minHeight: tapTarget.min + 8, backgroundColor: palette.card },
  wrap: { flexWrap: 'wrap' },
  shrink: { flexShrink: 1 },
  // The border is always drawn (clear when shut), so opening the row doesn't shift it.
  openRow: { flexDirection: 'column', alignItems: 'stretch', borderWidth: 1.5, borderColor: 'transparent' },
  openRowOn: { borderColor: palette.primary },
  // The small, calm Changed tag (mock-up: 11 pt / 800 in warm brown on its tint; the tint a step lighter in dark).
  changed: {
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.3,
    fontFamily: fontFamilyFor('sans', 800),
    color: palette.warning,
    backgroundColor: changedTint,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
    overflow: 'hidden',
  },
  choice: { flex: 1, minHeight: tapTarget.min, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  choicePrimary: { backgroundColor: smallPrimary },
  choiceSecondary: { borderWidth: borderWidth.secondaryButton, borderColor: palette.line },
  choiceOff: { opacity: 0.7 },
  choiceLabel: { textAlign: 'center' },
  more: { minWidth: tapTarget.min, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  moreDots: { color: palette.text2, letterSpacing: 2 },
  diff: { backgroundColor: palette.warningBg, color: palette.text },
  search: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill },
  searchInput: { minHeight: 44, paddingVertical: 0, color: palette.text },
  clear: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  // The white 9 pt initial needs 4.5 : 1: the burnt fill in the light refresh (5.8 : 1); today's colour otherwise.
  avatar: { width: 16, height: 16, borderRadius: 8, backgroundColor: smallPrimary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 9, lineHeight: 11, fontFamily: fontFamilyFor('sans', 800), color: palette.onPrimary },
});
