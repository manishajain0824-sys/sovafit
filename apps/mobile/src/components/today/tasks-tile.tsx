// Coach-assigned tasks on the phone (boards TK3, TK4): the Today tile, a task's meta line, the big tick and the Undo
// bar. The words and the order come from lib/tasks-logic.ts and the shared task rules.
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { taskMeta, taskOpensScan, type ClientTask, type IsoDate, type TaskMeta, type TaskState } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { useReduceMotion } from '@/components/ui/button';
import { ChevronIcon } from '@/components/ui/icons';
import { useSwipeDismiss } from '@/components/ui/use-swipe-dismiss';
import { fromLine, moreLine, undoToastText, type TileModel } from '@/lib/tasks-logic';
import { palette, pressedOpacity, smallPrimary, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { HERO_RADIUS } from './today-cards';
import { Divider } from '@/components/ui/divider';

export const TASKS_HREF = '/tasks';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

function MetaIcon({ icon, color }: { icon: TaskMeta['icon']; color: ColorValue }) {
  if (!icon) return null;
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      {icon === 'warning' ? (
        <>
          <Path d="M12 3 2 21h20L12 3z" />
          <Path d="M12 10v5M12 18h.01" />
        </>
      ) : icon === 'repeat' ? (
        <>
          <Path d="M17 2l4 4-4 4" />
          <Path d="M3 11V9a3 3 0 0 1 3-3h15" />
          <Path d="M7 22l-4-4 4-4" />
          <Path d="M21 13v2a3 3 0 0 1-3 3H3" />
        </>
      ) : (
        <>
          <Rect x={3} y={5} width={18} height={16} rx={2} />
          <Path d="M3 10h18M8 3v4M16 3v4" />
        </>
      )}
    </Svg>
  );
}

/** "Overdue · Thu 19 Nov" (red, with a warning icon), "Today · repeats daily", "Due Fri 27 Nov". */
export function TaskMetaLine({ state, today }: { state: TaskState; today: IsoDate }) {
  const { text } = useTheme();
  const meta = taskMeta(state, today, 'client');
  if (!meta) return null;
  const color = meta.tone === 'overdue' ? palette.danger : palette.ink;
  return (
    <View style={styles.metaRow}>
      <MetaIcon icon={meta.icon} color={color} />
      <Text style={[text('caption'), styles.meta, { color }]}>{meta.text}</Text>
    </View>
  );
}

/** The big round tick (56 pt). Done: filled done green with an on-success tick; tapping it then undoes. */
export function TaskTick({ task, done, onPress, testID }: { task: ClientTask; done: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={done ? `Done: ${task.title}. Tap to undo` : `Mark done: ${task.title}`}
      hitSlop={6}
      style={({ pressed }) => [styles.tick, done && styles.tickDone, pressed && styles.pressed]}
    >
      <Svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={done ? palette.onSuccess : palette.ink} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
        <Path d="M5 12.5l4.5 4.5L19 7.5" />
      </Svg>
    </Pressable>
  );
}

/**
 * An InBody scan task's action (owner, 5 Dec: "easy to mark a task done, but not to fill out the actual thing"): a
 * copper "Add scan" that opens the scan form instead of a tick. Saving the scan completes the task.
 */
export function ScanTaskButton({ task, onPress, testID }: { task: ClientTask; onPress: () => void; testID?: string }) {
  const { text, radius, space } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Add InBody scan: ${task.title}`}
      accessibilityHint="Opens the InBody scan form. Saving it marks the task done."
      hitSlop={6}
      style={({ pressed }) => [styles.scanButton, { borderRadius: radius.pill, paddingHorizontal: space[4] }, pressed && styles.pressed]}
    >
      <Text style={[text('button'), styles.bold, styles.onPrimary]}>Add scan</Text>
    </Pressable>
  );
}

/**
 * An InBody scan task's two actions: the copper "Add scan" first, and under it a small "Mark done" for a client whose
 * coach already typed the scan in (review 5 Dec: the client must never be stuck with a task they can't finish).
 */
export function ScanTaskActions({ task, onOpen, onDone, testID }: { task: ClientTask; onOpen: () => void; onDone: () => void; testID: string }) {
  const { text, space } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: space[1] }}>
      <ScanTaskButton testID={`${testID}-scan`} task={task} onPress={onOpen} />
      <Pressable
        testID={`${testID}-mark-done`}
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel={`Mark done without a scan: ${task.title}`}
        hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
        style={({ pressed }) => [styles.markDone, pressed && styles.pressed]}
      >
        <Text style={[text('caption'), styles.bold, styles.underline]}>Mark done</Text>
      </Pressable>
    </View>
  );
}

/** The note after an InBody scan saved from a task. */
export const SCAN_SAVED_TEXT = 'Scan saved. Your coach can see it.';

/**
 * A short ink note in a screen's footer ("Scan saved"), with no action: it goes by itself.
 */
export function NoteBar({ message, testID }: { message: string; testID: string }) {
  const { text, space, radius } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      style={[styles.row, styles.undoBar, { borderRadius: radius.card, paddingVertical: space[3], paddingHorizontal: space[4] }]}
    >
      <Text style={[text('body'), styles.flex, styles.onInk, styles.bold]}>{message}</Text>
    </View>
  );
}

/**
 * The Today tile (TK3): "From Luca", the most urgent open task with its meta line and the big tick, and "N more from
 * Luca ›". Tapping the tile (or the more line) opens Tasks from Luca. After a tick the next task slides in.
 */
export function TasksTile({
  model,
  today,
  coach,
  coachName,
  coachAvatarUrl,
  onTick,
  onOpenScan,
}: {
  model: TileModel;
  today: IsoDate;
  coach: string | null;
  coachName: string | null;
  coachAvatarUrl: string | null;
  onTick: (task: ClientTask) => void;
  /** An InBody scan task: opens the scan form (tapping the task or its "Add scan"). */
  onOpenScan: (task: ClientTask) => void;
}) {
  const { text, space, lift } = useTheme();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const slide = useRef(new Animated.Value(0)).current;
  const topId = model.top.task.id;
  const firstId = useRef(topId);
  useEffect(() => {
    // The first task appears as it is; each one after a tick slides in from the right.
    if (topId === firstId.current || reduceMotion) return;
    slide.setValue(40);
    Animated.timing(slide, { toValue: 0, duration: 220, useNativeDriver: true }).start();
  }, [topId, reduceMotion, slide]);

  const task = model.top.task;
  const scan = taskOpensScan(task);
  return (
    <View testID="today-tasks" style={[styles.tile, { borderRadius: HERO_RADIUS }, lift()]}>
      <View style={[styles.row, { padding: space[4], gap: space[3] }]}>
        <Pressable
          testID="today-tasks-open"
          onPress={() => (scan ? onOpenScan(task) : router.navigate(TASKS_HREF))}
          accessibilityRole="button"
          accessibilityHint={scan ? 'Opens the InBody scan form' : 'Opens all your tasks'}
          style={({ pressed }) => [styles.flex, pressed && styles.pressed]}
        >
          <Animated.View style={{ gap: TITLE_GAP, transform: [{ translateX: slide }] }}>
            <View style={[styles.row, { gap: space[2] }]}>
              <CoachAvatar name={coachName || 'Coach'} url={coachAvatarUrl} size={24} />
              <Text style={[text('caption'), styles.from]}>{fromLine(coach)}</Text>
            </View>
            <Text testID="today-tasks-title" style={[text('sectionHeading'), styles.title]}>
              {task.title}
            </Text>
            <TaskMetaLine state={model.top} today={today} />
          </Animated.View>
        </Pressable>
        {scan ? (
          <ScanTaskActions testID="today-tasks" task={task} onOpen={() => onOpenScan(task)} onDone={() => onTick(task)} />
        ) : (
          <TaskTick testID="today-tasks-tick" task={task} done={false} onPress={() => onTick(task)} />
        )}
      </View>
      {model.more > 0 ? (
        <Pressable
          testID="today-tasks-more"
          onPress={() => router.navigate(TASKS_HREF)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, styles.more, { paddingHorizontal: space[4], gap: space[2] }, pressed && styles.pressed]}
        >
          <Divider edge="top" />
          <Text style={[text('body'), styles.flex, styles.bold]}>{moreLine(model.more, coach)}</Text>
          <ChevronIcon size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The dark Undo bar after a tick (TK3): "Done · Luca will see it" and a lime Undo. */
export function TaskUndoBar({ coach, onUndo, onDismiss }: { coach: string | null; onUndo: () => void; onDismiss: () => void }) {
  return <UndoBar message={undoToastText(coach)} onUndo={onUndo} onDismiss={onDismiss} testID="task-undo-bar" undoTestID="task-undo" />;
}

/** The ink bar with one copper Undo (≥ 44 pt), shown in a screen's footer for a short while after an undoable action. */
export function UndoBar({
  message,
  onUndo,
  onDismiss,
  testID,
  undoTestID,
  undoLabel = 'Undo',
}: {
  message: string;
  onUndo: () => void;
  /** Swiped away (sideways or down). */
  onDismiss: () => void;
  testID: string;
  undoTestID: string;
  /** What a screen reader says for the button ("Undo swap"). */
  undoLabel?: string;
}) {
  const { text, space, radius } = useTheme();
  const swipe = useSwipeDismiss(onDismiss);
  return (
    <Animated.View
      testID={testID}
      accessibilityLiveRegion="polite"
      {...swipe.handlers}
      style={[styles.row, styles.undoBar, swipe.style, { borderRadius: radius.card, paddingVertical: space[2], paddingLeft: space[4], paddingRight: space[2], gap: space[3] }]}
    >
      <Text style={[text('body'), styles.flex, styles.onInk, styles.bold]}>{message}</Text>
      <Pressable
        testID={undoTestID}
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel={undoLabel}
        style={({ pressed }) => [styles.undoButton, { borderRadius: radius.pill, paddingHorizontal: space[4] }, pressed && styles.pressed]}
      >
        <Text style={[text('button'), styles.bold, styles.onPrimary]}>Undo</Text>
      </Pressable>
    </Animated.View>
  );
}

const TICK = 56;
/** Between the tile's lines (6 pt, as on the board). */
const TITLE_GAP = 6;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: pressedOpacity },
  tile: { backgroundColor: palette.card, overflow: 'hidden' },
  from: { fontFamily: fontFamilyFor('sans', 700), color: palette.text2 },
  title: { color: palette.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontFamily: fontFamilyFor('sans', 700) },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  more: { minHeight: 48 },
  tick: {
    width: TICK,
    height: TICK,
    borderRadius: TICK / 2,
    borderWidth: 2,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickDone: { backgroundColor: palette.success, borderColor: palette.success },
  undoBar: { alignSelf: 'stretch', backgroundColor: palette.ink, minHeight: 56 },
  onInk: { color: white },
  onPrimary: { color: palette.onPrimary },
  scanButton: { minHeight: 44, justifyContent: 'center', backgroundColor: smallPrimary },
  markDone: { minHeight: 24, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
  undoButton: { minHeight: 44, justifyContent: 'center', backgroundColor: smallPrimary },
});
