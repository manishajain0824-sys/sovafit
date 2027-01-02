'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { doneTasks, openTasks, taskDoneText, taskMeta, type ClientTask, type ErrorCode, type IsoDate, type TaskState } from '@caltracker/shared';
import { Button, Card, ErrorText } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import { useConfirm } from '@/app/(coach)/community/use-confirm';
import { deleteTask, setTaskDone } from '@/app/(coach)/clients/[clientId]/tasks-actions';
import { CheckIcon, TaskMetaIcon } from './task-icons';
import { TaskSheet } from './task-sheet';
import { CardIcon } from '@/components/ui/card-icon';
import styles from './tasks.module.css';

/**
 * The client Overview's "Tasks" card (board TK1): open tasks first, most urgent on top (overdue in red with a warning
 * icon and the word "Overdue"), a repeat icon on daily / weekly tasks, and a folded "Done (n)" with when each was
 * ticked. Each row's ⋯ has Edit, Mark done (or Mark not done) and Delete (which asks first). "+ Task" opens TK2.
 */
export function TasksCard({
  clientId,
  clientName,
  tasks,
  readOnly,
  today,
  timeZone,
  className,
}: {
  clientId: string;
  clientName: string;
  tasks: readonly ClientTask[];
  readOnly: boolean;
  /** The client's day (their time zone): overdue, "Due today" and Mark done follow it. */
  today: IsoDate;
  /** The client's time zone, for when each task was done; the viewer's own until known. */
  timeZone?: string | undefined;
  className?: string | undefined;
}) {
  const open = openTasks(tasks, today, { includeUpcoming: true });
  const done = doneTasks(tasks, today);
  const [showDone, setShowDone] = useState(false);
  const [sheet, setSheet] = useState<{ edit: ClientTask | null } | null>(null);
  const [status, setStatus] = useState<{ text: string; undo: ClientTask | null } | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startSave] = useTransition();
  const doneId = useId();
  const uid = useId();
  const { ask, dialog } = useConfirm();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const tickRefs = useRef(new Map<string, HTMLButtonElement>());
  // Set at once (not on the next render), so a double tap's second click is ignored even before React re-renders.
  const saving = useRef(false);

  /** `focusNext`: the tick's own list, in order; after the row moves to the other list, focus goes to the next row's tick. */
  function markDone(task: ClientTask, isDone: boolean, focusNext?: readonly TaskState[]) {
    if (saving.current) return;
    saving.current = true;
    setError(null);
    setBusyId(task.id);
    startSave(async () => {
      try {
        const outcome = await setTaskDone(task.id, isDone, today);
        if (!outcome.ok) return setError(outcome.code);
        setStatus(isDone ? { text: `Marked “${task.title}” done.`, undo: task } : { text: `“${task.title}” is open again.`, undo: null });
        if (focusNext) moveFocusAfter(task.id, focusNext);
      } catch (e) {
        setError(failureCode(e, 'save_offline'));
      } finally {
        saving.current = false;
        setBusyId(null);
      }
    });
  }

  // The ticked row leaves its list, so its tick (and the focus with it) would vanish: hand the focus to the next row's
  // tick in that list (skipping ticks that can't be used yet), or to the "Tasks" heading when it was the last.
  function moveFocusAfter(taskId: string, list: readonly TaskState[]) {
    const at = list.findIndex((s) => s.task.id === taskId);
    const next = list.slice(at + 1).find((s) => s.status !== 'upcoming');
    const target = next ? tickRefs.current.get(next.task.id) : undefined;
    (target ?? headingRef.current)?.focus();
  }

  function confirmDelete(task: ClientTask) {
    ask({
      historyId: `task-delete-${task.id}`,
      title: 'Delete this task?',
      body: `“${task.title}” will be removed for ${clientName}. This can’t be undone.`,
      confirmLabel: 'Delete task',
      onConfirm: async () => {
        const outcome = await deleteTask(task.id);
        if (outcome.ok) setStatus({ text: 'Task deleted.', undo: null });
        return outcome;
      },
    });
  }

  // The round tick in front of each row: one tap (or Space / Enter) marks the task done, and on a done row it marks it
  // not done, the same as the ⋯ menu. It was a picture only, so coaches tapped it and nothing happened. While a save is
  // in flight it ignores further taps, so a quick double tap can't mark it done and straight away open it again.
  const tick = (s: TaskState, list: readonly TaskState[], metaId?: string) => {
    const isDone = s.status === 'done';
    const upcoming = s.status === 'upcoming';
    const circle = (
      <span className={cx(styles.tickCircle, isDone && styles.tickDone)} aria-hidden="true">
        {isDone ? <CheckIcon /> : null}
      </span>
    );
    if (readOnly) return <span className={styles.tick}>{circle}</span>;
    const busy = busyId === s.task.id;
    const notYetId = `${uid}-${s.task.id}-not-yet`;
    return (
      <button
        ref={(el) => {
          if (el) tickRefs.current.set(s.task.id, el);
          else tickRefs.current.delete(s.task.id);
        }}
        type="button"
        role="checkbox"
        aria-checked={isDone}
        aria-label={`Done: ${s.task.title}`}
        aria-busy={busy || undefined}
        aria-describedby={upcoming ? [notYetId, metaId].filter(Boolean).join(' ') : undefined}
        disabled={upcoming}
        title={upcoming ? 'Not started yet' : undefined}
        className={cx(styles.tick, styles.tickButton)}
        onClick={() => markDone(s.task, !isDone, list)}
        data-testid="task-tick"
        data-ph-capture-attribute-label={isDone ? 'task_tick_undone' : 'task_tick_done'}
      >
        {circle}
        {upcoming ? (
          <span id={notYetId} className={styles.srOnly}>
            Not started yet.
          </span>
        ) : null}
      </button>
    );
  };

  const menu = (s: TaskState) =>
    readOnly ? null : (
      <MoreMenu
        label={`More for ${s.task.title}`}
        busy={busyId === s.task.id}
        className={styles.rowMenu}
        items={[
          { label: 'Edit', onSelect: () => (setStatus(null), setSheet({ edit: s.task })) },
          s.status === 'done'
            ? { label: 'Mark not done', onSelect: () => markDone(s.task, false) }
            : { label: 'Mark done', onSelect: () => markDone(s.task, true), disabled: s.status === 'upcoming' },
          { label: 'Delete…', danger: true, onSelect: () => confirmDelete(s.task) },
        ]}
      />
    );

  return (
    <Card className={cx(styles.card, className)} aria-labelledby="tasks-heading" data-testid="tasks-card">
      <div className={styles.cardHead} data-card-head="">
        <CardIcon name="tasks" />
        <h2 id="tasks-heading" ref={headingRef} className={styles.heading} tabIndex={-1}>
          Tasks
          <span className={styles.count} data-task-count="" data-ph-safe="">
            {' '}
            <span className={styles.countDot} data-count-dot="">· </span>
            {open.length} open
          </span>
        </h2>
        {readOnly ? null : (
          <Button variant="quiet" size="compact" onClick={() => (setStatus(null), setSheet({ edit: null }))} phSafe data-ph-capture-attribute-label="task_add">
            + Task
          </Button>
        )}
      </div>

      {open.length === 0 ? (
        <p className={styles.caption} data-ph-safe="" data-task-empty={done.length === 0 && !readOnly ? '' : undefined}>
          {done.length > 0 ? 'All done.' : readOnly ? 'No tasks.' : 'No tasks yet. Ask for a photo, a booking or a daily habit.'}
        </p>
      ) : (
        <ul className={styles.rows} aria-label="Open tasks, most urgent first">
          {open.map((s) => {
            const meta = taskMeta(s, today, 'coach');
            const metaId = meta ? `${uid}-${s.task.id}-meta` : undefined;
            return (
              <li key={s.task.id} className={styles.row} data-testid="task-row" data-status={s.status}>
                {tick(s, open, metaId)}
                <div className={styles.rowText}>
                  <span className={styles.title}>{s.task.title}</span>
                  {meta ? (
                    <span id={metaId} className={cx(styles.meta, meta.tone === 'overdue' && styles.overdue)}>
                      <TaskMetaIcon icon={meta.icon} />
                      {meta.text}
                    </span>
                  ) : null}
                  {s.task.note.trim() ? <span className={styles.note}>{s.task.note.trim()}</span> : null}
                </div>
                {menu(s)}
              </li>
            );
          })}
        </ul>
      )}

      {done.length > 0 ? (
        <div className={styles.done}>
          <button type="button" className={styles.doneToggle} aria-expanded={showDone} aria-controls={doneId} onClick={() => setShowDone((v) => !v)}>
            <span data-ph-safe="">Done ({done.length})</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={styles.chevron}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          <ul id={doneId} className={styles.rows} hidden={!showDone} aria-label="Done tasks, newest first">
            {done.map((s) => (
              <li key={s.task.id} className={cx(styles.row, styles.rowDone)} data-testid="task-done-row">
                {tick(s, done)}
                <div className={styles.rowText}>
                  <span className={styles.title}>{s.task.title}</span>
                  <span className={styles.meta}>{taskDoneText(s.doneAt!, today, { withTime: true, ...(timeZone ? { timeZone } : {}) })}</span>
                </div>
                {menu(s)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? <ErrorText code={error} /> : null}
      <div role="status" className={styles.status}>
        {status ? (
          <>
            <span>{status.text}</span>
            {status.undo ? (
              <button type="button" className={styles.undo} onClick={() => markDone(status.undo!, false)} data-ph-safe="">
                Undo
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      {sheet ? (
        <TaskSheet
          clientId={clientId}
          clientName={clientName}
          task={sheet.edit}
          today={today}
          onSaved={(text) => setStatus({ text, undo: null })}
          onDelete={sheet.edit ? () => confirmDelete(sheet.edit!) : undefined}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {dialog}
    </Card>
  );
}
