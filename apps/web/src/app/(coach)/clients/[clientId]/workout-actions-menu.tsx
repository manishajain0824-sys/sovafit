'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errorMessage, type IsoDate } from '@caltracker/shared';
import { AssignToClientsDialog } from '@/components/assign/assign-to-clients';
import { formatShortDay } from '@/components/calendar/format';
import { ReloadButton } from '@/components/reload-button';
import { STALE_DEPLOY_MESSAGE, failureCode, isStaleDeployError } from '@/lib/action-errors';
import { usePageRefresh } from '@/lib/page-refresh';
import styles from '@/components/calendar/calendar.module.css';
import { deleteClientWorkout, moveClientWorkout, saveToLibrary } from './actions';
import type { CalendarEntry } from './client-calendar';
import { DeleteDialog, ItemMenu, LibraryNameDialog, MoveDialog } from './item-menu';

/** A message for the page's toast, with a link ("Saved to Library · Open") or none. */
export type ActionMessage = { text: string; link?: { href: string; label: string } };

/**
 * One workout's ⋯ menu away from the calendar (the Overview's Today card): the calendar card's options and dialogs
 * (Log session or View log / Edit results, Edit, Move to…, Copy to…, Save to Library, Delete), each saved straight
 * away, then the page's data is read again and `onMessage` says what happened (the page shows it in an ActionToast,
 * which stays when this menu's workout is gone). Focus goes back to the ⋯ afterwards.
 */
export function WorkoutActionsMenu({
  clientId,
  clientName,
  entry,
  today,
  onMessage,
}: {
  onMessage: (message: ActionMessage | null) => void;
  clientId: string;
  clientName: string;
  entry: CalendarEntry;
  /** The coach's own today, from the browser. */
  today: IsoDate;
}) {
  const refresh = usePageRefresh();
  const buttonId = `workout-menu-${entry.id}`;
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [returnFocus, setReturnFocus] = useState(false);
  const say = (text: string, link?: { href: string; label: string }) => onMessage(link ? { text, link } : { text });
  const failed = (e: unknown) => say(isStaleDeployError(e) ? STALE_DEPLOY_MESSAGE : errorMessage('save_offline'));

  // Focus back on the ⋯ once a dialog it opened has gone (after the dialog's own focus step).
  const dialogOpen = moving || deleting || copying || naming !== null;
  useEffect(() => {
    if (dialogOpen || !returnFocus) return;
    requestAnimationFrame(() => document.getElementById(buttonId)?.focus());
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturnFocus(false);
  }, [dialogOpen, returnFocus, buttonId]);

  const opening = (open: () => void) => () => {
    setReturnFocus(true);
    open();
  };

  async function move(date: IsoDate) {
    try {
      const outcome = await moveClientWorkout({ workoutId: entry.id, date, today });
      if (!outcome.ok) {
        say(errorMessage(outcome.code));
        return;
      }
      say(`Moved ${entry.name} to ${formatShortDay(date)}.`);
      refresh();
    } catch (e) {
      failed(e);
    }
  }

  async function remove() {
    try {
      await deleteClientWorkout(entry.id);
      say(`Deleted ${entry.name}.`);
      refresh();
    } catch (e) {
      failed(e);
    }
  }

  async function toLibrary() {
    const saved = (s: { id: string }) => say('Saved to Library', { href: `/workouts/${s.id}`, label: 'Open' });
    try {
      const outcome = await saveToLibrary({ workoutId: entry.id });
      if (outcome.ok) saved(outcome);
      else if (outcome.code === 'library_name_taken' && outcome.suggestion) {
        setReturnFocus(true);
        setNaming(outcome.suggestion);
      } else say(errorMessage(outcome.code));
    } catch (e) {
      const code = failureCode(e, 'library_save_failed');
      say(code === 'stale_deploy' ? STALE_DEPLOY_MESSAGE : errorMessage(code));
    }
  }

  const logHref = entry.logId ? `/clients/${clientId}/logs/${entry.logId}` : undefined;
  return (
    <>
      {entry.logId ? (
        <ItemMenu
          item={entry}
          buttonId={buttonId}
          logHref={logHref}
          resultsHref={`${logHref}?edit=1`}
          onCopy={opening(() => setCopying(true))}
          onSaveToLibrary={() => void toLibrary()}
          onDelete={opening(() => setDeleting(true))}
        />
      ) : (
        <ItemMenu
          item={entry}
          buttonId={buttonId}
          sessionHref={entry.date <= today ? `/clients/${clientId}/log/${entry.id}` : undefined}
          editHref={`/clients/${clientId}/workouts/${entry.id}`}
          onMove={opening(() => setMoving(true))}
          {...(entry.date >= today ? {} : { moveLabel: 'Move to another day' })}
          onCopy={opening(() => setCopying(true))}
          onSaveToLibrary={() => void toLibrary()}
          onDelete={opening(() => setDeleting(true))}
        />
      )}

      {moving ? (
        <MoveDialog
          entry={entry}
          clientName={clientName}
          today={today}
          onMove={(date) => {
            setMoving(false);
            void move(date);
          }}
          onClose={() => setMoving(false)}
        />
      ) : null}
      {copying ? (
        <AssignToClientsDialog
          source={{ kind: 'copy', id: entry.id, name: entry.name, date: entry.date }}
          preselect={[clientId]}
          onDone={(message) => {
            setCopying(false);
            say(message);
            refresh();
          }}
          onClose={() => setCopying(false)}
        />
      ) : null}
      {naming !== null ? (
        <LibraryNameDialog
          entry={entry}
          suggestion={naming}
          onSaved={(s) => say('Saved to Library', { href: `/workouts/${s.id}`, label: 'Open' })}
          onClose={() => setNaming(null)}
        />
      ) : null}
      {deleting ? (
        <DeleteDialog
          entry={entry}
          clientName={clientName}
          onDelete={() => {
            setDeleting(false);
            void remove();
          }}
          onClose={() => setDeleting(false)}
        />
      ) : null}

    </>
  );
}

/** The page's toast for ActionMessages (8 s, or until the coach acts on a reload prompt). */
export function ActionToast({ message, onDismiss }: { message: ActionMessage | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!message || message.text === STALE_DEPLOY_MESSAGE) return;
    const timer = setTimeout(onDismiss, 8000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);
  return (
    // data-overlay-edge: an open ⋯ menu keeps clear of the toast (menu-placement.ts).
    <div className={styles.toastRegion} aria-live="assertive" data-overlay-edge="bottom">
      {message ? (
        <div className={styles.toast}>
          <span>{message.text}</span>
          {message.text === STALE_DEPLOY_MESSAGE ? <ReloadButton className={styles.smallButton} /> : null}
          {message.link ? (
            <Link href={message.link.href} className={styles.smallButton}>
              {message.link.label}
            </Link>
          ) : null}
          <button type="button" className={styles.smallButton} onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}
