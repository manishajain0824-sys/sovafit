// "Swap today's workout" (approved swap mockup, 2026-11-29): Build my own (a blank workout, named first, in the same
// sheet: no sheet opens another) or one done before. The planned workout stays on today as "Swapped". Without a
// planned workout (a rest day's "Log a workout anyway", Workouts' "+ Log a workout not on the plan") it is "Log a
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
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useKeyboardPad } from '@/components/metrics/log-metric-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { didItLabel, localToday, planChangesLine, planChangesParts, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import { Button, Divider, ErrorText } from '@/components/ui';
import { ChevronIcon, CloseIcon } from '@/components/ui/icons';
import { SearchIcon } from '@/components/food/icons';
import { BackButton, SheetHeader } from '@/components/ui/nav-buttons';
import { PlusIcon } from '@/components/today/icons';
import { closeAsking } from '@/lib/use-discard-guard';
import { fetchPickerData, fetchProgramChoices, type PickerData } from '@/lib/workout-swap-api';
import { daySwapMessage, swapPageDays, tradeBlock } from '@/lib/day-swap-logic';
import type { DayTradeResult, DayUndo } from '@/lib/day-trade';
import { useSwapWeek } from '@/lib/use-swap-week';
import { weekdayShort } from '@/lib/workouts';
import { useSwapWithoutStart } from '@/lib/swap-without-start-flag';
import { exerciseCountLabel, swapSheetCopy, withoutAlternates, type ProgramChoice, type SwapAlternate } from '@/lib/workout-swap-logic';
import { filterPicker, noMatchLine, planExerciseNames, searchWords, workoutSearchVisible } from '@/lib/workout-picker-search';
import { changedTint, contentMaxWidth, inputFill, palette, pressedOpacity, sheetFill, smallPrimary } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { UndoBar } from '@/components/today/tasks-tile';
import { DEFAULT_UNPLANNED_NAME, NameForm, nameDirty } from './name-sheet';
import { SwapDays, useSwapDaysDrag } from './swap-days';

const PAST_FAILED = 'Couldn’t load your workouts. Check your connection and try again.';

type Past = { state: 'loading' } | { state: 'error' } | ({ state: 'ready' } & PickerData);
const NOTHING: PickerData = { coachFirstName: null, coach: [], repeat: [] };

const NO_DAYS: ReturnType<typeof swapPageDays> = { raised: [], pickable: [] };

/** Room above the sheet, under the status bar (as the iOS page sheet it replaced). */
const TOP_GAP = 10;

/** Trading two days of the week from this page (MJ, 24 Dec 2026): the screen's trade call and its Undo (use-day-trade.ts). */
export type SwapSheetDays = {
  trade: (a: IsoDate, b: IsoDate, undoing: boolean, message: string) => Promise<DayTradeResult | null>;
  undo: DayUndo | null;
  dismissUndo: () => void;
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
}) {
  const { text, space, radius, colors, lift, caret } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [step, setStep] = useState<'choose' | 'name'>('choose');
  const [draft, setDraft] = useState(DEFAULT_UNPLANNED_NAME);
  const [past, setPast] = useState<Past>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [program, setProgram] = useState<ProgramChoice[]>([]);
  // Tapping a pick or a program workout selects it; "Swap to X" confirms (mockup).
  // "Swap for a workout you did before" sits behind a ⋯ while swapping (Luis #51).
  const [moreOpen, setMoreOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selected, setSelected] = useState<{ kind: 'alternate' | 'program'; id: string; name: string } | null>(null);
  // Swapping with the switch off: only the coach's picks, nothing else is read.
  const picksOnly = plannedName !== null && !allowAll;

  // The search field (and the Swap button) stay above the keyboard: the page sheet starts below the top of the screen,
  // so pad by what the keyboard covers (as the metric sheets) and scroll the field into view once it is up.
  const keyboardPad = useKeyboardPad(visible);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const searchY = useRef(0);
  useEffect(() => {
    if (keyboardPad <= 0) return;
    const t = setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, searchY.current - space[3]), animated: true }), 250);
    return () => clearTimeout(t);
  }, [keyboardPad]);

  useEffect(() => {
    if (!visible) return;
    setStep('choose');
    setDraft(DEFAULT_UNPLANNED_NAME);
    setOpenId(null);
    setQuery('');
    setSelected(null);
    setMoreOpen(false);
    setHistoryOpen(false);
  }, [visible]);

  // The coming days (Luis #49), and which of them may trade places: hold one and drag it onto another.
  const week = useSwapWeek({ on: visible && plannedName !== null, swappingId, allowSwap: allowAll });
  const { ctx } = week;
  const { raised } = useMemo(() => (ctx ? swapPageDays(ctx) : NO_DAYS), [ctx]);
  const canTrade = (a: IsoDate, b: IsoDate) => ctx !== null && raised.includes(a) && raised.includes(b) && tradeBlock(a, b, ctx) === null;
  // One trade at a time. After one that changes today the page closes, and nothing more is taken until it opens again.
  const [trading, setTrading] = useState(false);
  const tradingRef = useRef(false);
  const [dayError, setDayError] = useState<string | null>(null);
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
  }, [visible]);

  async function tradeDays(a: IsoDate, b: IsoDate, { undoing = false }: { undoing?: boolean } = {}) {
    if (tradingRef.current || starting !== null || (!undoing && !canTrade(a, b))) return;
    const today = ctx?.today ?? localToday();
    const mine = opening.current;
    const here = () => isOpen.current && opening.current === mine;
    tradingRef.current = true;
    setTrading(true);
    setDayError(null);
    const message = daySwapMessage(a, b, ctx?.week ?? [], weekdayShort);
    // The rows trade places as the finger lifts; a refusal puts them back.
    week.move(a, b);
    const result = await dayTrade.trade(a, b, undoing, message);
    if (!result?.ok && opening.current === mine) week.move(a, b);
    if (result && !result.ok) {
      if (here()) setDayError(result.message);
      else Alert.alert(result.message);
    }
    if (opening.current !== mine) return;
    // Today changed: back to the screen, which shows the Undo bar.
    if (result?.ok && (a === today || b === today)) {
      if (here()) onClose();
      return;
    }
    tradingRef.current = false;
    setTrading(false);
    if (result?.ok) week.reload();
  }
  const inSight = useRef<ComponentRef<typeof View>>(null);
  const dayDrag = useSwapDaysDrag({
    open: visible,
    days: week.days,
    bounds: inSight,
    canLift: (d) => !tradingRef.current && starting === null && raised.includes(d),
    canDrop: canTrade,
    onTrade: (a, b) => void tradeDays(a, b),
    checkOn: ctx,
  });

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setProgram([]);
    if (picksOnly) {
      setPast({ state: 'ready', ...NOTHING });
      return;
    }
    setPast({ state: 'loading' });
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

  const dirty = step === 'name' && nameDirty(draft);
  const close = () => closeAsking(dirty, onClose);
  const now = new Date().toISOString();
  const withoutStart = useSwapWithoutStart();
  const copy = swapSheetCopy(plannedName, withoutStart);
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
  const picks = swapping ? alternates : [];
  // "From your program" stands in for "From your coach" when the planned workout is from a program.
  const programShown = swapping && !picksOnly ? withoutAlternates(program, picks) : [];
  // Past workouts (the client's own) stay behind the ⋯ until asked for, when swapping a planned workout (Luis #51).
  const historyHidden = swapping && !picksOnly && !historyOpen;
  const repeatShown = historyHidden ? [] : shown.repeat;
  const confirm = () => {
    if (!selected) return;
    if (selected.kind === 'alternate') onAlternate?.(selected.id);
    else onProgram?.(selected.id);
  };
  // Build my own: first when logging a workout, last (under Other options) when swapping.
  const buildOwn = (
            <Pressable
              testID="swap-build-own"
              onPress={() => setStep('name')}
              accessibilityRole="button"
              accessibilityLabel="Build my own"
              accessibilityHint="Add exercises as you go"
              style={({ pressed }) => [styles.option, styles.row, { borderRadius: radius.button, padding: space[3], gap: space[3] }, lift(), pressed && styles.pressed]}
            >
              <View style={[styles.optionIcon, { borderRadius: radius.input }]}>
                <PlusIcon color={colors.copperText} />
              </View>
              <View style={styles.flex}>
                <Text style={text('sectionHeading')}>Build my own</Text>
                <Text style={[text('caption'), styles.muted]}>Add exercises as you go</Text>
              </View>
              <ChevronIcon size={18} />
            </Pressable>
  );
  const groupHeader = (id: string, title: string) => (
    <Text testID={id} style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
      {title}
    </Text>
  );
  const choiceRow = (key: string, testID: string, title: string, caption: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      testID={testID}
      onPress={onPress}
      disabled={starting !== null}
      accessibilityRole="radio"
      accessibilityLabel={`${title}, ${caption}`}
      accessibilityState={{ selected: on, checked: on, disabled: starting !== null }}
      style={({ pressed }) => [styles.past, styles.row, rowPadding, lift(), on && styles.selectedRow, pressed && styles.pressed]}
    >
      <View style={[styles.flex, { gap: 2 }]}>
        <Text style={[text('body'), styles.bold]} numberOfLines={2}>
          {title}
        </Text>
        <Text style={[text('caption'), styles.muted]} numberOfLines={1}>
          {caption}
        </Text>
      </View>
      <View style={[styles.radio, on && styles.radioOn]} />
    </Pressable>
  );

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
          <View style={[styles.column, { padding: space[4], gap: space[4] }]}>
            <View style={[styles.row, { gap: space[2] }]}>
              <BackButton testID="swap-back" accessibilityLabel={copy.back} onPress={() => setStep('choose')} />
              <View style={styles.flex}>
                <SheetHeader title="Build my own" closeTestID="swap-close" onClose={close} />
              </View>
            </View>
            <NameForm draft={draft} onChange={setDraft} busy={starting === 'unplanned'} onStart={onBuild} />
          </View>
        ) : (
          <View ref={inSight} collapsable={false} style={styles.flex}>
          <ScrollView
            ref={scrollRef}
            scrollEnabled={!dayDrag.lifted}
            contentContainerStyle={[styles.column, { padding: space[4], gap: space[3] }]}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            testID="swap-sheet"
          >
            <SheetHeader title={copy.title} closeTestID="swap-close" onClose={close} />
            <Text style={[text('body'), styles.muted]}>{picksOnly ? `Your coach added these for today. Pick one to do instead of ${plannedName}.` : copy.intro}</Text>
            {week.days.length > 0 ? (
              <View testID="swap-calendar" style={[{ gap: space[1] }, styles.calendar]}>
                {groupHeader('swap-calendar-header', 'Your coming days')}
                <SwapDays days={week.days} raised={raised} busy={trading || starting !== null} drag={dayDrag} />
              </View>
            ) : null}
            {picks.length > 0 ? groupHeader('picker-picks-header', 'Your coach’s picks for today') : null}
            {picks.map((a) =>
              choiceRow(a.id, `picker-alt-${a.id}`, a.name, exerciseCountLabel(a.exerciseCount), selected?.id === a.id, () =>
                setSelected({ kind: 'alternate', id: a.id, name: a.name }),
              ),
            )}
            {programShown.length > 0 ? groupHeader('picker-program-header', 'From your program') : null}
            {programShown.map((w) =>
              choiceRow(w.id, `picker-program-${w.id}`, w.name, `Day ${w.day} · ${exerciseCountLabel(w.exerciseCount)}`, selected?.id === w.id, () =>
                setSelected({ kind: 'program', id: w.id, name: w.name }),
              ),
            )}
            {swapping && !picksOnly ? (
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
            {moreOpen && historyHidden ? (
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
            {searchable ? (
              <View
                style={[styles.search, { borderRadius: radius.input, paddingLeft: space[3], gap: space[2] }]}
                onLayout={(e) => {
                  searchY.current = e.nativeEvent.layout.y;
                }}
              >
                <SearchIcon />
                <TextInput
                  selectionColor={caret}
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
            {past.state === 'ready' && !picksOnly && programShown.length === 0 && past.coach.length === 0 && past.repeat.length === 0 ? (
              <Text testID="swap-past-empty" style={[text('body'), styles.muted]}>
                No workouts yet. Build your own instead.
              </Text>
            ) : null}
            {noMatch ? (
              <View testID="picker-search-empty" style={{ gap: space[1], paddingVertical: space[2] }}>
                <Text style={[text('body'), styles.bold]}>{noMatchLine(query)}</Text>
                <Text style={[text('caption'), styles.muted]}>Try another word, or tap Build my own to start from scratch.</Text>
              </View>
            ) : null}
            {past.state === 'ready' && programShown.length === 0 && shown.coach.length > 0 ? (
              <Text testID="picker-coach-header" style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
                Your program
              </Text>
            ) : null}
            {past.state === 'ready' && programShown.length === 0
              ? shown.coach.map((c) => {
                  const busy = starting === `coach:${c.plan.id}`;
                  const coach = past.coachFirstName ? `Coach ${past.coachFirstName}` : 'Your coach';
                  const count = `${c.exerciseCount} ${c.exerciseCount === 1 ? 'exercise' : 'exercises'}`;
                  return (
                    <Pressable
                      key={c.plan.id}
                      testID={`picker-coach-${c.plan.id}`}
                      onPress={() => onCoachPlan(c.plan)}
                      disabled={starting !== null}
                      accessibilityRole="button"
                      accessibilityLabel={`${c.plan.name}, ${coach}, ${count}, ${c.when}`}
                      accessibilityHint="Starts your coach’s workout as written"
                      accessibilityState={{ busy, disabled: starting !== null }}
                      style={({ pressed }) => [styles.past, styles.row, rowPadding, lift(), pressed && styles.pressed]}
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
            {past.state === 'ready' && repeatShown.length > 0 ? (
              <Text testID="picker-repeat-header" style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
                Repeat what you did
              </Text>
            ) : null}
            {past.state === 'ready'
              ? repeatShown.map((p) => {
                  const when = didItLabel(p.finishedAt, now);
                  const busy = starting === `past:${p.logId}`;
                  const changed = p.changes !== null && p.plan !== null;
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
                        disabled={starting !== null}
                        accessibilityRole="button"
                        accessibilityLabel={`${p.name}, ${when}`}
                        accessibilityHint="Starts this workout with your own weights"
                        accessibilityState={{ busy, disabled: starting !== null }}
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
                                disabled={starting !== null}
                                accessibilityRole="button"
                                accessibilityLabel={b.title}
                                accessibilityState={{ busy: b.busy, disabled: starting !== null }}
                                style={({ pressed }) => [
                                  styles.choice,
                                  { borderRadius: radius.pill },
                                  b.primary ? styles.choicePrimary : styles.choiceSecondary,
                                  starting !== null && !b.busy && styles.choiceOff,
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
            {swapping && !picksOnly ? buildOwn : null}
          </ScrollView>
          </View>
        )}
        {step === 'choose' && swapping && (picks.length > 0 || programShown.length > 0 || raised.length > 0) ? (
          <View style={[styles.column, styles.footer, { paddingHorizontal: space[4], paddingTop: space[3], gap: space[2] }]}>
            <Divider edge="top" />
            {dayError ? (
              <ErrorText testID="swap-day-error" code="swap_save_failed">
                {dayError}
              </ErrorText>
            ) : null}
            {dayTrade.undo ? (
              <UndoBar
                message={dayTrade.undo.message}
                onUndo={() => dayTrade.undo && void tradeDays(dayTrade.undo.a, dayTrade.undo.b, { undoing: true })}
                onDismiss={dayTrade.dismissUndo}
                testID="day-swap-undo-bar"
                undoTestID="day-swap-undo"
                undoLabel="Undo day swap"
              />
            ) : null}
            <Button
              testID="swap-confirm"
              title={selected ? `Swap to ${selected.name}` : 'Pick a workout above'}
              disabled={selected === null || starting !== null}
              busy={selected !== null && starting === `${selected.kind === 'alternate' ? 'alternate' : 'coach'}:${selected.id}`}
              onPress={confirm}
            />
            <Text testID="swap-coach-sees" style={[text('caption'), styles.muted, styles.center]}>
              Your coach will see that you swapped.
            </Text>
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
