import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { borderWidth } from '@caltracker/design-tokens';
import { taskDoneText, type TaskState } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { TaskMetaLine, TaskTick, TaskUndoBar } from '@/components/today/tasks-tile';
import { Screen } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { BackButton } from '@/components/ui/nav-buttons';
import { coachFirst, listModel, listTitle } from '@/lib/tasks-logic';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useTasks } from '@/lib/use-tasks';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';

/**
 * "Tasks from Luca" (board TK4), opened from the Today tile or a due-day push: the open tasks, most urgent first, with
 * the coach's note under each; a tick works as on Today, with Undo. Done tasks fold away under "Done (n)", newest
 * first, with the day each was done.
 */
export default function Tasks() {
  const { text, space } = useTheme();
  const coach = useCoachProfile();
  const first = coachFirst(coach?.name);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const tasks = useTasks(refreshKey);
  const list = useMemo(() => (tasks.tasks ? listModel(tasks.tasks, tasks.ticks, tasks.today) : null), [tasks.tasks, tasks.ticks, tasks.today]);
  const toastTask = tasks.ticks.toast ? tasks.tasks?.find((t) => t.id === tasks.ticks.toast!.taskId) ?? null : null;

  async function refresh() {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    await tasks.reload();
    setRefreshing(false);
  }

  const row = (s: TaskState, done: boolean) => (
    <View key={s.task.id} testID={done ? 'task-done-row' : 'task-row'} style={[styles.row, styles.divider, { paddingVertical: space[3], gap: space[3] }]}>
      <View style={[styles.flex, { gap: 2 }]}>
        <Text style={[text('sectionHeading'), done && styles.struck]}>{s.task.title}</Text>
        {done ? (
          <Text style={[text('caption'), styles.bold]}>{taskDoneText(s.doneAt!, tasks.today, { withTime: false })}</Text>
        ) : (
          <TaskMetaLine state={s} today={tasks.today} />
        )}
        {!done && s.task.note.trim() ? <Text style={[text('caption'), styles.muted]}>{s.task.note.trim()}</Text> : null}
      </View>
      <TaskTick task={s.task} done={done} onPress={() => (done ? tasks.undo(s.task) : tasks.tick(s.task))} />
    </View>
  );

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      footer={toastTask ? <TaskUndoBar coach={first} onUndo={() => tasks.undo(toastTask)} /> : undefined}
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
        <View>
          <Text style={[text('caption'), styles.overline]}>{`OPEN · ${list.open.length}`}</Text>
          {list.open.length === 0 ? (
            <Text style={[text('body'), styles.muted, { paddingVertical: space[3] }]}>Nothing to do right now.</Text>
          ) : (
            list.open.map((s) => row(s, false))
          )}
          {list.done.length > 0 ? (
            <>
              <Pressable
                testID="tasks-done-toggle"
                onPress={() => setShowDone((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showDone }}
                style={({ pressed }) => [styles.row, styles.divider, styles.toggle, pressed && styles.pressed]}
              >
                <Text style={[text('sectionHeading'), styles.flex]}>{`Done (${list.done.length})`}</Text>
                <ChevronIcon size={18} direction={showDone ? 'down' : 'right'} />
              </Pressable>
              {showDone ? list.done.map((s) => row(s, true)) : null}
            </>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: pressedOpacity },
  divider: { borderTopWidth: borderWidth.card, borderTopColor: palette.border },
  toggle: { minHeight: 56 },
  overline: { color: palette.inkMuted, fontFamily: fontFamilyFor('sans', 800), letterSpacing: 0.4, paddingBottom: 8 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  muted: { color: palette.inkMuted },
  struck: { color: palette.inkMuted, textDecorationLine: 'line-through' },
});
