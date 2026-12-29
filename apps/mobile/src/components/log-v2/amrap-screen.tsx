// The AMRAP page on the phone (AMRAP plan PR 5): before, running, paused, time is up, Edit reps and its countdown, in one
// full-screen window like big-timer-view (so the logger's sideways swipe can't start). Every number comes from the saved
// log: amrapClock for the time, use-amrap for every action (saved at once), @caltracker/shared for rounds and totals.
// Only what the pictures draw is here (drawing-v16, v12, v9); what is not drawn is listed in checks/amrap-phone-screens/NOTES.md.
import {
  AMRAP_MAX_TOTAL,
  amrapClock,
  amrapEndDraft,
  amrapKey,
  amrapLabel,
  amrapRoundReps,
  amrapRoundTimes,
  canSaveAmrap,
  compareAmrap,
  draftRounds,
  draftTotal,
  hasOwnReps, hasOwnRepsWith,
  roundsText,
  type AmrapEndDraft,
  type AmrapScore,
  type LogBlockDoc,
} from '@caltracker/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, AccessibilityInfo, AppState, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AccentEdge } from '@/components/ui/accent-edge';
import { Modal } from '@/components/ui/app-modal';
import { Button, Card } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { playAmrapTick } from '@/lib/amrap-sound';
import { amrapScores } from '@/lib/amrap-scores-run';
import { timerEndHaptic } from '@/lib/log-notifications';
import { useActiveLog } from '@/lib/use-active-log';
import { useAmrap } from '@/lib/use-amrap';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { AmrapCountdown } from './amrap-countdown';
import { clockText, deadAfter, dropsCountdown, needsScroll, newRoundSeen, pressCounts, repsLine, roundTimeRows, savedOk, skipLinkShown, SKIP_NOTE, endAskSub, stepReps, timeUpDead, touchAreaLive, LONG_PRESS_MS, SHEET_CLOSE_DEAD_MS } from './amrap-logic';
import { AMRAP_MAX_FONT, ClockBlock, HandIcon, Note, OWN_REPS_NOTE, PAUSED_NOTE, PAUSED_ONLY_NOTE, PencilIcon, PlayIcon, RoundButton, RoundList, RoundTimes, SheetFrame, StepRow, TopBar, type ExRow } from './amrap-parts';

const LARGE_TEXT_SCALE = 1.5;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/**
 * HOOK POINT: keep the screen awake while the clock runs. PR 5 is built on the base without feature/timer-screen-awake
 * (it changes package.json and conflicts), so this does nothing yet. When that branch is in, call its keep-awake here
 * with `active`, and nothing else in this file changes.
 */
export function useAmrapAwake(active: boolean): void {
  void active;
}

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function AmrapScreen({
  blockId,
  title,
  details,
  userId,
  onClose,
  onSaved,
  onSkipped,
}: {
  blockId: string;
  /** The workout's name, shown beside the X before the start and at the end. */
  title: string;
  details: Record<string, ExerciseDetail>;
  userId: string | null;
  /** X where there is nothing to end: leaves the workout screen as its own X does. */
  onClose: () => void;
  /** Save score done: on to the next exercise, or the workout's summary. */
  onSaved: () => void;
  /** Skip it: the logger remembers this AMRAP as skipped (its window stays shut), then moves on like onSaved. */
  onSkipped: () => void;
}) {
  const { log } = useActiveLog();
  const a = useAmrap(blockId);
  const { logText, space } = useTheme();
  // The drawn hero card keeps this screen's own spacing.
  const heroBox = { padding: space[4.5], gap: space[2.5] };
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const largest = fontScale >= LARGE_TEXT_SCALE;
  const now = useNow(250);
  const block: LogBlockDoc | undefined = log?.blocks.find((b) => b.id === blockId);
  const clock = block && log ? amrapClock(block, log.status, now) : null;
  const phase = clock?.phase ?? 'before';

  // Screen-only state: never in the log (plan section 5).
  const [sheet, setSheet] = useState<null | 'reps' | 'end' | 'skip'>(null);
  const [draft, setDraft] = useState<number[]>([]);
  const [endDraft, setEndDraft] = useState<AmrapEndDraft | null>(null);
  const [restart, setRestart] = useState(false);
  const [countdown, setCountdown] = useState(false);
  const [ask, setAsk] = useState(false);
  const [scores, setScores] = useState<AmrapScore[]>([]);
  const endedSince = useRef<number | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const long = useRef(false);
  const [contentH, setContentH] = useState(0);
  const [spaceH, setSpaceH] = useState(0);
  /** When a sheet or the question last closed, and when Keep going was tapped: the spot under the finger ignores taps for 0.5 s. */
  const closedAt = useRef<number | null>(null);
  const keepGoingAt = useRef<number | null>(null);
  const announced = useRef(0);
  const saving = useRef(false);
  const skipOpenedAt = useRef<number | null>(null);
  const skipping = useRef(false);
  const closedNow = () => deadAfter(closedAt.current, Date.now(), SHEET_CLOSE_DEAD_MS);
  // Closing the question any way (Keep going, its X, Back) starts the 0.5 s no-round window.
  const closeAsk = () => {
    keepGoingAt.current = Date.now();
    setAsk(false);
  };
  const closeSheet = () => {
    closedAt.current = Date.now();
    setSheet(null);
  };

  useAmrapAwake(phase === 'running');

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void amrapScores.load(userId).then((l) => alive && setScores(l)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId]);

  // Phone locked, app put away or killed during the countdown: dropped; the log stays paused and waits for Resume.
  useEffect(() => {
    if (!countdown) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (dropsCountdown(s)) setCountdown(false);
    });
    return () => sub.remove();
  }, [countdown]);

  // The time ran out under the question: it closes and Time is up shows. Time up also closes the Edit sheet's countdown.
  useEffect(() => {
    if (phase === 'ended') {
      setAsk(false);
      setCountdown(false);
      if (sheet === 'reps') setSheet(null);
      endedSince.current ??= Date.now();
    } else endedSince.current = null;
  }, [phase, sheet]);

  const rows: ExRow[] = useMemo(() => {
    if (!block) return [];
    const reps = amrapRoundReps(block);
    return block.exercises.map((e, i) => ({ id: e.id, name: e.exerciseName, reps: reps[i] ?? 0, detail: details[e.exerciseId] }));
  }, [block, details]);

  if (!block || !log || !clock) return null;
  const st = block.amrap?.state ?? null;
  const rounds = st && st.startedAt !== null ? st.laps.length : (block.amrap?.rounds ?? 0);
  const times = amrapRoundTimes(block);
  const own = hasOwnReps(block);
  const notCompared = hasOwnRepsWith(block, draft.length ? draft : rows.map((r) => r.reps));
  const cmp = compareAmrap(amrapKey(block), scores, log.id, log.startedAt, phase === 'ended' ? rounds : null);
  const names = rows.map((r) => r.name);
  const seconds = block.amrap?.seconds ?? 0;
  const long8 = rows.length >= 5;
  const lastTime = times.at(-1)?.seconds ?? null;

  const openReps = () => {
    setDraft(rows.map((r) => r.reps));
    setSheet('reps');
  };
  const onEdit = () => {
    // The phase is worked out from the clock at this tap, not from the last render (up to 250 ms old).
    const live = amrapClock(block, log.status, Date.now()).phase;
    if (live === 'ended' || phase === 'ended' || sheet) return;
    if (live === 'running') {
      // Pause at once (its own save); the touch area is off from this moment, so no round can be tapped under the sheet.
      setRestart(true);
      void a.beginEdit();
    } else setRestart(false);
    openReps();
  };
  const closeReps = (keep: boolean) => {
    closeSheet();
    const after = () => {
      if (restart && !dropsCountdown(AppState.currentState ?? 'active')) setCountdown(true);
      setRestart(false);
    };
    if (keep) void a.setReps(draft).then(after);
    else after();
  };
  const finishCountdown = () => {
    setCountdown(false);
    void a.startAfterCountdown();
  };
  const onRound = async () => {
    if (!touchAreaLive({ phase, countdown, sheet: sheet !== null, ask })) return;
    if (deadAfter(keepGoingAt.current, Date.now(), SHEET_CLOSE_DEAD_MS)) return;
    announced.current = Math.max(announced.current, st?.laps.length ?? 0);
    const before = announced.current;
    const next = await a.tap();
    const after = next?.blocks.find((b) => b.id === blockId)?.amrap?.state?.laps.length ?? before;
    if (newRoundSeen(before, after)) {
      announced.current = after;
      timerEndHaptic();
      void playAmrapTick();
      const t = amrapRoundTimes(next!.blocks.find((b) => b.id === blockId)!).at(-1)?.seconds;
      AccessibilityInfo.announceForAccessibility(`Round ${after} done${t != null ? ` in ${clockText(t * 1000)}` : ''}`);
    }
  };
  const onX = () => {
    if (phase === 'before' || phase === 'ended') onClose();
    else setAsk(true);
  };
  const openSkip = () => {
    if (sheet || closedNow()) return;
    skipOpenedAt.current = Date.now();
    setSheet('skip');
  };
  // Skip it: no score is saved; on like Save score. Once only, and not in the 0.5 s after the question opened.
  const skipIt = () => {
    if (skipping.current || deadAfter(skipOpenedAt.current, Date.now(), SHEET_CLOSE_DEAD_MS)) return;
    skipping.current = true;
    closeSheet();
  };
  // The next thing may be a pop-up (the finish sheet), and iOS drops one opened while the question is still closing.
  const skipClosed = () => {
    if (skipping.current) onSkipped();
  };
  const openEnd = () => {
    if (timeUpDead(endedSince.current, Date.now())) return;
    setEndDraft(amrapEndDraft(block));
    setSheet('end');
  };

  const stateText = phase === 'paused' ? 'Paused' : null;
  const clockPaused = phase === 'paused';
  const passed = clockText(clock.passedMs);
  const left = clockText(clock.leftMs, 'up');
  const infoRight = own ? 'Your reps today' : cmp.last ? `Last time: ${roundsText(cmp.last.rounds)}` : null;
  const roundTimesCard = <RoundTimes rows={roundTimeRows(times, long8 || largest ? 1 : 3, clock.green && !clockPaused ? rounds : null)} right={infoRight} empty={times.length === 0} tall={!(long8 || largest)} />;
  const touchLive = touchAreaLive({ phase, countdown, sheet: sheet !== null, ask });
  void stateText;

  const body = (() => {
    if (countdown) {
      return <AmrapCountdown round={clock.roundInProgress ?? rounds + 1} reps={repsLine(rows.map((r) => r.reps), names)} onDone={finishCountdown} onSkip={finishCountdown} />;
    }
    if (phase === 'before') {
      return (
        <>
          <TopBar title={title} onClose={onX} closeLabel="Leave workout" edit={null} pause={null} />
          <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3], flexGrow: 1 }} bounces={false}>
            <Card testID="amrap-plan" variant="hero" style={heroBox}>
              <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.caps, styles.kicker]}>{amrapLabel(block)}</Text>
              <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={styles.serif}>As many rounds as you can</Text>
              <View style={styles.between}>
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong]}>{own ? 'One round · your reps' : 'One round'}</Text>
                <Pressable testID="amrap-edit-reps" onPress={openReps} accessibilityRole="button" accessibilityLabel="Edit reps" hitSlop={8} style={styles.link}>
                  <PencilIcon size={14} />
                  <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.linkText]}>Edit reps</Text>
                </Pressable>
              </View>
              <View>
                {rows.map((r) => (
                  <View key={r.id} style={styles.planRow}>
                    <Divider edge="top" />
                    <ExerciseThumb name={r.name} detail={r.detail} testID={`amrap-thumb-${r.id}`} size={44} rounded={10} />
                    <Text numberOfLines={2} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong, styles.flex]}>{r.name}</Text>
                    <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('sectionHeading'), styles.strong]}>{r.reps}</Text>
                  </View>
                ))}
              </View>
            </Card>
            {!own && cmp.last ? (
              <View testID="amrap-last-time" style={[styles.lastRow, { padding: space[3] }]}>
                <AccentEdge radius={14} width={3} tint={palette.primary} />
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.strong, styles.flex]}>{`Last time · ${dayText(cmp.last.at)}`}</Text>
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong]}>{roundsText(cmp.last.rounds)}</Text>
              </View>
            ) : null}
            <View style={styles.flex} />
            <View style={styles.hint}>
              <View style={styles.hintIcon}><HandIcon size={20} color={palette.onPrimary} /></View>
              <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.flex, { color: palette.text }]}>
                {'When it runs, '}
                <Text style={styles.strong}>tap anywhere</Text>
                {' on the screen after each round. We keep the time.'}
              </Text>
            </View>
            <Button
              testID="amrap-start"
              title="Start"
              size="logging"
              onPress={() => {
                if (closedNow()) return;
                void a.start();
              }}
            />
            <Pressable testID="amrap-skip" onPress={openSkip} accessibilityRole="button" accessibilityLabel="Skip this AMRAP" hitSlop={8} style={[styles.link, styles.skipLink]}>
              <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.linkText]}>Skip this AMRAP</Text>
            </Pressable>
          </ScrollView>
        </>
      );
    }
    if (phase === 'ended') {
      const total = (i: number) => block.exercises[i]?.sets[0]?.actualReps ?? 0;
      const canSave = canSaveAmrap(block);
      return (
        <>
          <TopBar title={title} onClose={onX} closeLabel="Leave workout" edit={null} pause={null} />
          <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3], flexGrow: 1 }} bounces={false}>
            <Card testID="amrap-score" variant="hero" style={heroBox}>
              <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.caps, styles.kicker]}>Time is up</Text>
              <Text testID="amrap-score-rounds" maxFontSizeMultiplier={AMRAP_MAX_FONT} style={styles.serifBig}>{roundsText(rounds)}</Text>
              {own ? (
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.soft]}>With your own reps today. Not compared with earlier scores.</Text>
              ) : cmp.last ? (
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.soft]}>{`Last time: ${roundsText(cmp.last.rounds)}`}</Text>
              ) : null}
            </Card>
            <Card testID="amrap-totals" variant="l1" accent style={{ padding: space[3], gap: 0 }}>
              <View style={styles.between}>
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong]}>Reps in total</Text>
                <Pressable testID="amrap-edit-end" onPress={openEnd} accessibilityRole="button" accessibilityLabel="Edit reps" hitSlop={8} style={styles.link}>
                  <PencilIcon size={14} />
                  <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.linkText]}>Edit reps</Text>
                </Pressable>
              </View>
              {rows.map((r, i) => (
                <View key={r.id} style={styles.planRow}>
                  <Divider edge="top" />
                  <ExerciseThumb name={r.name} detail={r.detail} testID={`amrap-total-thumb-${r.id}`} size={44} rounded={10} />
                  <Text numberOfLines={2} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong, styles.flex]}>{r.name}</Text>
                  <Text testID={`amrap-total-${i}`} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('sectionHeading'), styles.strong]}>{total(i)}</Text>
                </View>
              ))}
            </Card>
            <View style={styles.flex} />
            {!canSave ? <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.soft, styles.centre]}>{rounds === 0 ? SKIP_NOTE : 'Add your reps with Edit reps to save a score.'}</Text> : null}
            <Button
              testID="amrap-save"
              title="Save score"
              size="logging"
              ariaDisabled={!canSave}
              onPress={() => {
                // Checked at the press: not within 2 s of Time is up, not 0.5 s after a sheet closed, not twice.
                if (!canSave || timeUpDead(endedSince.current, Date.now()) || closedNow() || saving.current) return;
                saving.current = true;
                void a.save().then(
                  (l) => {
                    saving.current = false;
                    if (savedOk(l, blockId)) onSaved();
                  },
                  () => {
                    saving.current = false;
                  },
                );
              }}
            />
            {skipLinkShown(phase, rounds, canSave) ? (
              <Pressable testID="amrap-skip" onPress={openSkip} accessibilityRole="button" accessibilityLabel="Skip this AMRAP" hitSlop={8} style={[styles.link, styles.skipLink]}>
                <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.linkText]}>Skip this AMRAP</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </>
      );
    }
    // Running or paused (frames 3 to 6): the touch area is one Pressable under the top bar and the clock.
    const green = clock.green && !clockPaused;
    const card = (
      <Card testID="amrap-round-card" variant="hero" style={heroBox}>
        <RoundList rows={rows} own={own} long={long8} largest={largest} />
        <RoundButton rounds={rounds} green={green} paused={clockPaused} />
        {clockPaused ? (
          <Button testID="amrap-resume" title="Resume" size="logging" icon={<PlayIcon size={14} />} iconFirst onPress={() => {
            if (!closedNow()) void a.resume();
          }} />
        ) : green ? (
          <Text testID="amrap-green" maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.greenText]}>{`✓ Round ${rounds} done${lastTime !== null ? ` in ${clockText(lastTime * 1000)}` : ''}`}</Text>
        ) : (
          <View style={styles.tapHint}>
            <HandIcon size={20} />
            <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.linkText]}>Tap anywhere after each round</Text>
          </View>
        )}
      </Card>
    );
    // The clock block is inside the touch area too (tap anywhere below the top bar); the bottom strip is padded in.
    const content = (
      <View style={{ paddingBottom: insets.bottom }}>
        <ClockBlock passed={passed} left={left} fraction={seconds > 0 ? clock.passedMs / (seconds * 1000) : 0} paused={clockPaused} />
        <View style={{ padding: space[4], gap: space[3] }}>
          {card}
          {roundTimesCard}
        </View>
      </View>
    );
    // Scrolls only when the content is taller (small phone, large text); the ScrollView is AROUND the Pressable, so a scroll cancels the press by itself.
    const scrolls = needsScroll(contentH, spaceH);
    return (
      <>
        <TopBar title={null} onClose={onX} closeLabel="End this AMRAP" edit={onEdit} pause={clockPaused ? null : () => void a.pause()} />
        <ScrollView style={styles.flex} scrollEnabled={scrolls} bounces={false} onLayout={(e: LayoutChangeEvent) => setSpaceH(e.nativeEvent.layout.height)} onContentSizeChange={(_w, h) => setContentH(h)} contentContainerStyle={styles.grow}>
          {touchLive ? (
            <Pressable
              testID="amrap-touch-area"
              style={styles.grow}
              delayLongPress={LONG_PRESS_MS}
              onPressIn={(e) => {
                long.current = false;
                down.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
              }}
              onLongPress={() => {
                long.current = true;
              }}
              onPress={(e) => {
                const up = e.nativeEvent.pageX === undefined ? null : { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
                const counts = pressCounts(down.current, up, long.current);
                down.current = null;
                if (counts) void onRound();
              }}
              accessibilityRole="button"
              accessibilityLabel="Round done"
              accessibilityValue={{ text: `${roundsText(rounds)} done` }}
              accessibilityActions={[{ name: 'timeLeft', label: `${left} left` }]}
              onAccessibilityAction={() => AccessibilityInfo.announceForAccessibility(`${left} left`)}
            >
              <View pointerEvents="none" style={styles.grow}>{content}</View>
            </Pressable>
          ) : (
            <View style={styles.grow}>{content}</View>
          )}
        </ScrollView>
      </>
    );
  })();

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => (countdown ? undefined : sheet ? (sheet === 'reps' ? closeReps(false) : closeSheet()) : ask ? closeAsk() : onX())}>
      <SafeAreaView testID="amrap-screen" style={[styles.flex, { backgroundColor: countdown ? palette.primary : palette.bg }]} edges={phase === 'running' || phase === 'paused' ? (countdown ? ['top', 'bottom', 'left', 'right'] : ['top', 'left', 'right']) : ['top', 'bottom', 'left', 'right']}>
        {body}
        <SheetFrame
          testID="amrap-reps-sheet"
          visible={sheet === 'reps'}
          title="Edit reps"
          sub={phase === 'before' ? 'Reps in one round. Only for today.' : `From round ${clock.roundInProgress ?? rounds + 1} on. The rounds you finished keep their reps.`}
          onClose={() => closeReps(false)}
        >
          <View>
            {rows.map((r, i) => (
              <StepRow key={r.id} testID={`amrap-step-${i}`} name={r.name} detail={r.detail} value={draft[i] ?? r.reps} onStep={(s) => setDraft((d) => stepReps(d, i, s))} />
            ))}
          </View>
          {phase === 'before' ? (notCompared ? <Note>{OWN_REPS_NOTE}</Note> : null) : <Note>{notCompared ? PAUSED_NOTE : PAUSED_ONLY_NOTE}</Note>}
          <Button testID="amrap-reps-done" title="Done" size="logging" onPress={() => closeReps(true)} />
        </SheetFrame>
        <SheetFrame
          testID="amrap-end-sheet"
          visible={sheet === 'end' && endDraft !== null}
          title="Edit reps"
          sub="Fix the rounds, or add reps from a round you did not finish."
          onClose={closeSheet}
        >
          {endDraft ? (
            <>
              <View>
                <StepRow testID="amrap-end-rounds" picture={false} name="Rounds" value={endDraft.rounds} canDown={endDraft.rounds > 0} onStep={(s) => setEndDraft((d) => (d ? draftRounds(block, d, s) : d))} />
                {rows.map((r, i) => (
                  <StepRow
                    key={r.id}
                    testID={`amrap-end-${i}`}
                    name={r.name}
                    detail={r.detail}
                    value={endDraft.totals[i] ?? 0}
                    canDown={(endDraft.totals[i] ?? 0) > 0}
                    canUp={(endDraft.totals[i] ?? 0) < AMRAP_MAX_TOTAL}
                    onStep={(s) => setEndDraft((d) => (d ? draftTotal(d, i, (d.totals[i] ?? 0) + s) : d))}
                  />
                ))}
              </View>
              <Button
                testID="amrap-end-done"
                title="Done"
                size="logging"
                onPress={() => {
                  const d = endDraft;
                  closeSheet();
                  void a.applyEnd(d);
                }}
              />
            </>
          ) : null}
        </SheetFrame>
        <SheetFrame testID="amrap-skip-sheet" closeX={false} visible={sheet === 'skip' && skipLinkShown(phase, rounds, canSaveAmrap(block))} title="Skip this AMRAP?" sub="No score is saved. You go on with the rest of your workout." onClose={closeSheet} onDismiss={skipClosed}>
          <Button testID="amrap-skip-it" title="Skip it" size="logging" onPress={skipIt} />
          <Button testID="amrap-skip-back" title="Go back" variant="secondary" size="logging" onPress={closeSheet} />
        </SheetFrame>
        <SheetFrame testID="amrap-ask-sheet" closeX={false} visible={ask && phase !== 'ended'} title="End this AMRAP?" sub={endAskSub(rounds)} onClose={closeAsk}>
          <Button
            testID="amrap-keep-going"
            title="Keep going"
            size="logging"
            onPress={closeAsk}
          />
          <Button
            testID="amrap-end-now"
            title="End now"
            variant="secondary"
            size="logging"
            onPress={() => {
              setAsk(false);
              void a.end();
            }}
          />
        </SheetFrame>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  centre: { textAlign: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  caps: { color: palette.text2, letterSpacing: 1, textTransform: 'uppercase', fontFamily: fontFamilyFor('sans', 700) },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  soft: { color: palette.text2 },
  serif: { fontSize: 26, lineHeight: 32, color: palette.text, fontFamily: fontFamilyFor('serif', 700) },
  serifBig: { fontSize: 40, lineHeight: 48, color: palette.text, fontFamily: fontFamilyFor('serif', 700) },
  skipLink: { alignSelf: 'center', justifyContent: 'center' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  linkText: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700) },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  kicker: { color: palette.copperText },
  lastRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: palette.card, overflow: 'hidden' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hintIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  tapHint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  greenText: { textAlign: 'center', color: palette.successText, fontFamily: fontFamilyFor('sans', 700) },
});
