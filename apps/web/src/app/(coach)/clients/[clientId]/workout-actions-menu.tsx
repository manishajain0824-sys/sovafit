'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { errorMessage, type IsoDate } from '@caltracker/shared';
import { AssignToClientsDialog } from '@/components/assign/assign-to-clients';
import { formatShortDay } from '@/components/calendar/format';
import { ReloadButton } from '@/components/reload-button';
import { STALE_DEPLOY_MESSAGE, failureCode, isStaleDeployError } from '@/lib/action-errors';
import { usePageRefresh } from '@/lib/page-refresh';
import { createBrowserSupabase } from '@/lib/supabase/client';
import styles from '@/components/calendar/calendar.module.css';
import { deleteClientWorkout, moveClientWorkout, saveLoggedToLibrary, saveToLibrary, swapClientWorkout } from './actions';
import { SwapDialog, canSwap } from './swap-dialog';
import type { CalendarEntry } from './client-calendar';
import { DeleteDialog, ItemMenu, LibraryNameDialog, MoveDialog } from './item-menu';

/** A message for the page's toast, with a link ("Saved to Library · Open") or none. */
export type ActionMessage = { text: string; link?: { href: string; label: string } };

/**
 * One workout's ⋯ menu away from the calendar (the Overview's Today card): the calendar card's options and dialogs
 * (View log / Edit results, Edit, Move to…, Swap…, Copy to…, Save to Library or a greyed "In Library", Delete), each saved
 * straight away, then the page's data is read again and `onMessage` says what happened (the page shows it in an
 * ActionToast, which stays when this menu's workout is gone). No "Log session": the Today card's own copper button is
 * that. Focus goes back to the ⋯ afterwards; once a delete or move has taken the workout off the card (this menu
 * goes), `onGone` is told, so the page can put focus on what replaces it.
 */
export function WorkoutActionsMenu({
  clientId,
  clientName,
  entry,
  today,
  onMessage,
  onGone,
  dayWorkouts = [],
}: {
  onMessage: (message: ActionMessage | null) => void;
  onGone?: () => void;
  /** The client's workouts by day, for the Move window's quick days ("free", "1 workout") and its busy-day note. */
  dayWorkouts?: readonly { date: IsoDate; name: string; id?: string }[];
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
  const [swapping, setSwapping] = useState(false);
  const [naming, setNaming] = useState<{ suggestion: string; asDone: boolean } | null>(null);
  const [returnFocus, setReturnFocus] = useState(false);
  // Deleted or moved here: when this menu leaves the page, focus moves on (onGone).
  const gone = useRef(false);
  const goneRef = useRef(onGone);
  useEffect(() => {
    goneRef.current = onGone;
  }, [onGone]);
  useEffect(
    () => () => {
      if (gone.current) goneRef.current?.();
    },
    [],
  );
  const say = (text: string, link?: { href: string; label: string }) => onMessage(link ? { text, link } : { text });
  // Stale deploy: the reload prompt; no answer at all (the connection): the offline message; a refusal: say what failed.
  const failed = (e: unknown, what: string) =>
    say(isStaleDeployError(e) ? STALE_DEPLOY_MESSAGE : e instanceof TypeError ? errorMessage('save_offline') : `Couldn't ${what}. Please try again.`);

  // "In Library" (greyed) like the calendar, for a copy that is still exactly a library workout. Asked once the card
  // shows; until then (or if the question fails) "Save to Library" stays, and the server still refuses a clash.
  const [inLibrary, setInLibrary] = useState(false);
  useEffect(() => {
    let live = true;
    void createBrowserSupabase()
      .rpc('untouched_library_copies', { p_ids: [entry.id] })
      .then(({ data }) => {
        if (live) setInLibrary((data ?? []).includes(entry.id));
      });
    return () => {
      live = false;
    };
  }, [entry.id]);

  // Focus back on the ⋯ once a dialog it opened has gone (after the dialog's own focus step).
  const dialogOpen = moving || deleting || copying || swapping || naming !== null;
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
    // Set first: the page's data can come back (and this menu go) before the action's own answer does.
    gone.current = true;
    try {
      const outcome = await moveClientWorkout({ workoutId: entry.id, date, today });
      if (!outcome.ok) {
        gone.current = false;
        say(errorMessage(outcome.code));
        return;
      }
      say(`Moved ${entry.name} to ${formatShortDay(date)}.`);
      refresh();
    } catch (e) {
      gone.current = false;
      failed(e, `move ${entry.name}`);
    }
  }

  // The same row is replaced in place, so this menu stays (focus comes back to its ⋯); the page's data is read again.
  async function swap(workout: { id: string; name: string }) {
    try {
      const outcome = await swapClientWorkout({ workoutId: entry.id, libraryId: workout.id });
      if (!outcome.ok) {
        say(errorMessage(outcome.code));
        return;
      }
      say(`Swapped ${entry.name} for ${workout.name} on ${formatShortDay(entry.date)}.`);
      refresh();
    } catch (e) {
      failed(e, `swap ${entry.name}`);
    }
  }

  async function remove() {
    gone.current = true;
    try {
      await deleteClientWorkout(entry.id);
      say(`Deleted ${entry.name}.`);
      refresh();
    } catch (e) {
      gone.current = false;
      failed(e, `delete ${entry.name}`);
    }
  }

  // `asDone`: what the client did (from its log), not the plan; the plan's "In Library" doesn't change.
  async function toLibrary(asDone = false) {
    const saved = (s: { id: string }) => say('Saved to Library', { href: `/workouts/${s.id}`, label: 'Open' });
    try {
      const outcome = asDone && entry.logId ? await saveLoggedToLibrary({ logId: entry.logId }) : await saveToLibrary({ workoutId: entry.id });
      if (outcome.ok) {
        saved(outcome);
        if (!asDone) setInLibrary(true);
      }
      else if (outcome.code === 'library_name_taken' && outcome.suggestion) {
        setReturnFocus(true);
        setNaming({ suggestion: outcome.suggestion, asDone });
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
          inLibrary={inLibrary}
          onSaveDoneToLibrary={() => void toLibrary(true)}
          onDelete={opening(() => setDeleting(true))}
        />
      ) : (
        <ItemMenu
          item={entry}
          buttonId={buttonId}
          editHref={`/clients/${clientId}/workouts/${entry.id}`}
          onMove={opening(() => setMoving(true))}
          {...(entry.date >= today ? {} : { moveLabel: 'Move to another day' })}
          onSwap={canSwap(entry) ? opening(() => setSwapping(true)) : undefined}
          onCopy={opening(() => setCopying(true))}
          onSaveToLibrary={() => void toLibrary()}
          inLibrary={inLibrary}
          onDelete={opening(() => setDeleting(true))}
        />
      )}

      {moving ? (
        <MoveDialog
          entry={entry}
          clientName={clientName}
          today={today}
          dayWorkouts={dayWorkouts}
          onMove={(date) => {
            setMoving(false);
            void move(date);
          }}
          onClose={() => setMoving(false)}
        />
      ) : null}
      {swapping ? (
        <SwapDialog
          entry={entry}
          clientName={clientName}
          onPick={(w) => {
            setSwapping(false);
            void swap(w);
          }}
          onClose={() => setSwapping(false)}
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
          suggestion={naming.suggestion}
          asDone={naming.asDone}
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
