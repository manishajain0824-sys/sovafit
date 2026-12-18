import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { localToday, taskDoneText, taskOpensScan, type ClientTask, type TaskState } from '@caltracker/shared';
import { InBodyScanSheet } from '@/components/metrics/inbody-scan-sheet';
import { scanTaskFor } from '@/lib/inbody-scan-logic';
import { useScanSaved } from '@/lib/use-scan-saved';
import { CoachAvatar } from '@/components/coach-avatar';
import { NoteBar, SCAN_SAVED_TEXT, ScanTaskActions, TaskMetaLine, TaskTick, TaskUndoBar } from '@/components/today/tasks-tile';
import { Screen } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { BackButton } from '@/components/ui/nav-buttons';
import { coachFirst, listModel, listTitle } from '@/lib/tasks-logic';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useTasks } from '@/lib/use-tasks';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { accentSmall, groupSpace, radius } from '@caltracker/design-tokens';
import { AccentEdge } from '@/components/ui/accent-edge';
import { Card } from '@/components/ui/card';
import { SectionLabel } from '@/components/ui/kit-parts';

/**
 * "Tasks from Luca" (board TK4), opened from the Today tile or a due-day push: the open tasks, most urgent first, with
 * the coach's note under each; a tick works as on Today, with Undo. Done tasks fold away under "Done (n)", newest
 * first, with the day each was done.
 */
export default function Tasks() {
  const { text, space, scheme } = useTheme();
  const coach = useCoachProfile();
  const first = coachFirst(coach?.name);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [scanTask, setScanTask] = useState<ClientTask | null>(null);
  const tasks = useTasks(refreshKey);
  // "Scan saved" after an InBody scan task's scan, before the task leaves.
  const scanSaved = useScanSaved(useCallback(() => void tasks.reload(), [tasks.reload]));
  const list = useMemo(() => (tasks.tasks ? listModel(tasks.tasks, tasks.ticks, tasks.today) : null), [tasks.tasks, tasks.ticks, tasks.today]);
  const toastTask = tasks.ticks.toast ? tasks.tasks?.find((t) => t.id === tasks.ticks.toast!.taskId) ?? null : null;

  async function refresh() {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    await tasks.reload();
    setRefreshing(false);
  }

  // An open InBody scan task leads to the scan form (tap the task or "Add scan"); a done one keeps its tick (Undo).
  const row = (s: TaskState, done: boolean, hero = false) => {
    const scan = !done && taskOpensScan(s.task);
    return (
    <Card key={s.task.id} testID={done ? 'task-done-row' : 'task-row'} variant={hero ? 'hero' : 'row'} style={[styles.row, styles.task, { gap: space[3] }, scan && styles.wrap]}>
      {hero ? <AccentEdge radius={radius.card - 1} width={accentSmall[scheme].lineWidth} tint={accentSmall[scheme].line} /> : null}
      <Pressable
        disabled={!scan}
        onPress={() => setScanTask(s.task)}
        accessibilityRole={scan ? 'button' : undefined}
        accessibilityHint={scan ? 'Opens the InBody scan form' : undefined}
        style={({ pressed }) => [scan ? styles.full : styles.flex, { gap: 2 }, pressed && styles.pressed]}
      >
        <Text style={[text('sectionHeading'), done && styles.struck]}>{s.task.title}</Text>
        {done ? (
          <Text style={[text('caption'), styles.bold]}>{taskDoneText(s.doneAt!, tasks.today, { withTime: false })}</Text>
        ) : (
          <TaskMetaLine state={s} today={tasks.today} />
        )}
        {!done && s.task.note.trim() ? <Text style={[text('caption'), styles.muted]}>{s.task.note.trim()}</Text> : null}
      </Pressable>
      {scan ? (
        <ScanTaskActions testID="task" task={s.task} onOpen={() => setScanTask(s.task)} onDone={() => tasks.tick(s.task)} />
      ) : (
        <TaskTick task={s.task} done={done} onPress={() => (done ? tasks.undo(s.task) : tasks.tick(s.task))} />
      )}
    </Card>
    );
  };

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      footer={
        scanSaved.saved ? (
          <NoteBar testID="scan-saved-bar" message={SCAN_SAVED_TEXT} />
        ) : toastTask ? (
          <TaskUndoBar coach={first} onUndo={() => tasks.undo(toastTask)} onDismiss={tasks.hideToast} />
        ) : undefined
      }
    >
      <View style={{ gap: space[3] }}>
        <BackButton testID="back" accessibilityLabel="Back to Today" fallback="/today" />
        <View style={[styles.row, { gap: space[3] }]}>
          <CoachAvatar name={coach?.name || 'Coach'} url={coach?.avatarUrl ?? null} size={44} />
          <Text style={[text('screenTitle'), styles.flex]} accessibilityRole="header">
            {listTitle(first)}
          </Text>
        </View>
      </View>

      {list === null ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
      {list ? (
        <View style={{ gap: groupSpace.betweenCards }}>
          <SectionLabel>{`OPEN · ${list.open.length}`}</SectionLabel>
          {list.open.length === 0 ? (
            <Text style={[text('body'), styles.muted, { paddingVertical: space[3] }]}>Nothing to do right now.</Text>
          ) : (
            list.open.map((s, i) => row(s, false, i === 0))
          )}
          {list.done.length > 0 ? (
            <>
              <Pressable
                testID="tasks-done-toggle"
                onPress={() => setShowDone((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showDone }}
                style={({ pressed }) => [styles.row, styles.toggle, pressed && styles.pressed]}
              >
                <Text style={[text('sectionHeading'), styles.flex]}>{`Done (${list.done.length})`}</Text>
                <ChevronIcon size={18} direction={showDone ? 'down' : 'right'} />
              </Pressable>
              {showDone ? list.done.map((s) => row(s, true)) : null}
            </>
          ) : null}
        </View>
      ) : null}

      <InBodyScanSheet
        visible={scanTask !== null}
        task={scanTask ? scanTaskFor(scanTask, tasks.ticks, localToday()) : null}
        onClose={() => setScanTask(null)}
        onSaved={scanSaved.onSaved}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: pressedOpacity },
  toggle: { minHeight: 56, paddingHorizontal: 6 },
  task: { paddingVertical: 12, paddingLeft: 16 },
  wrap: { flexWrap: 'wrap' },
  full: { width: '100%', gap: 2 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  muted: { color: palette.text2 },
  struck: { color: palette.text2, textDecorationLine: 'line-through' },
});
