import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { completionFor, completionToUndo, localToday, type ClientTask, type IsoDate } from '@caltracker/shared';
import { useSession } from './session';
import { completeTask, fetchMyTasks, uncompleteTask } from './tasks-api';
import { EMPTY_TICKS, UNDO_MS, createSerialQueue, tickReducer, withTicks, type TickState } from './tasks-logic';

const TICK_FAILED = 'Couldn’t mark this done. Check your connection and try again.';
const UNDO_FAILED = 'Couldn’t undo. Check your connection and try again.';

export type UseTasks = {
  /** The server's tasks, null until first read (or when they can't be read: the tile simply doesn't show). */
  tasks: ClientTask[] | null;
  ticks: TickState;
  today: IsoDate;
  /** Ticks a task done (its current occurrence). The next task slides in and the Undo toast shows. */
  tick: (task: ClientTask) => void;
  /** Undoes a tick (from the toast, or a done task's tick in the list). */
  undo: (task: ClientTask) => void;
  hideToast: () => void;
  reload: () => Promise<void>;
};

/**
 * The client's coach-assigned tasks with the tick and Undo (boards TK3, TK4). Read each time the screen comes into
 * view and when `refreshKey` changes. A tick is sent at once (so the coach sees it). Each task's sends run in tap
 * order, so a quick Undo (or tick → Undo → tick) always ends as the last tap said.
 */
export function useTasks(refreshKey = 0): UseTasks {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [state, setState] = useState<{ key: string; tasks: ClientTask[] } | null>(null);
  const [ticks, dispatch] = useReducer(tickReducer, EMPTY_TICKS);
  const [today, setToday] = useState<IsoDate>(() => localToday());
  const key = userId && workspaceId ? `${userId}.${workspaceId}` : null;
  const latest = useRef(0);
  // Each task's sends run in tap order (tick → Undo → tick ends as the last tap said).
  const queue = useRef(createSerialQueue());
  const ticksRef = useRef(ticks);
  ticksRef.current = ticks;

  const reload = useCallback(async () => {
    if (!userId || !workspaceId) return;
    const ticket = ++latest.current;
    setToday(localToday());
    try {
      const tasks = await fetchMyTasks(userId, workspaceId);
      if (ticket === latest.current) setState({ key: `${userId}.${workspaceId}`, tasks });
    } catch {
      // Best effort: the tile stays as it was (or hidden) without signal.
    }
  }, [userId, workspaceId]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useEffect(() => {
    if (refreshKey > 0) void reload();
  }, [refreshKey, reload]);

  // The Undo toast goes after a few seconds.
  useEffect(() => {
    if (!ticks.toast) return;
    const t = setTimeout(() => dispatch({ type: 'hideToast' }), UNDO_MS);
    return () => clearTimeout(t);
  }, [ticks.toast]);

  const tick = useCallback(
    (task: ClientTask) => {
      const day = localToday();
      const seen = withTicks([task], ticksRef.current)[0];
      const add = completionFor(seen, day);
      if (!add) return;
      dispatch({ type: 'tick', taskId: task.id, occurredOn: add.occurredOn, at: new Date().toISOString() });
      const job = queue.current.run(task.id, () => completeTask(task.id, add.occurredOn));
      void job.done.then(
        async () => {
          if (!job.isLatest()) return; // a newer tap for this task decides what shows
          await reload();
          if (job.isLatest()) dispatch({ type: 'settled', taskId: task.id });
        },
        async () => {
          if (!job.isLatest()) return;
          dispatch({ type: 'failed', taskId: task.id });
          await reload();
          Alert.alert(TICK_FAILED);
        },
      );
    },
    [reload],
  );

  const undo = useCallback(
    (task: ClientTask) => {
      const day = localToday();
      const seen = withTicks([task], ticksRef.current)[0];
      const remove = completionToUndo(seen, day);
      if (!remove) return;
      dispatch({ type: 'undo', taskId: task.id, occurredOn: remove.occurredOn });
      // Queued behind the tick it undoes, so the delete never runs before the insert.
      const job = queue.current.run(task.id, () => uncompleteTask(task.id, remove.occurredOn));
      void job.done.then(
        async () => {
          if (!job.isLatest()) return;
          await reload();
          if (job.isLatest()) dispatch({ type: 'settled', taskId: task.id });
        },
        async () => {
          if (!job.isLatest()) return;
          dispatch({ type: 'failed', taskId: task.id });
          await reload();
          Alert.alert(UNDO_FAILED);
        },
      );
    },
    [reload],
  );

  return {
    tasks: state && state.key === key ? state.tasks : null,
    ticks,
    today,
    tick,
    undo,
    hideToast: useCallback(() => dispatch({ type: 'hideToast' }), []),
    reload,
  };
}
