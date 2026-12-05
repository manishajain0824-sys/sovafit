'use client';

import { useEffect, useRef, useState } from 'react';
import type { WorkoutHints } from '@caltracker/shared';
import { WorkoutChoices, type ChoiceWorkout } from '@/components/assign/workout-choices';
import { formatShortDay } from '@/components/calendar/format';
import { calendarItemDomId, focusCalendarItem, type CalendarItem } from '@/components/calendar/month-calendar';
import { AdaptiveDialog, Button, ErrorText, type AdaptiveDialogHandle } from '@/components/ui';
import { swapChoices } from './actions';
import type { CalendarEntry } from './client-calendar';
import styles from '@/components/calendar/calendar.module.css';
import page from './client-page.module.css';

/**
 * Focus back on a calendar card's ⋯ (the workout keeps its id when swapped), or the card itself, or its day's
 * "+N more" when it is folded away. The Last/Next and Today cards put focus on their own ⋯ after this.
 */
export function focusItemMenu(itemId: string): void {
  const handle = document.getElementById(calendarItemDomId(itemId));
  const menu = handle?.parentElement?.querySelector<HTMLElement>('[data-item-controls] button[aria-haspopup="menu"]');
  if (menu && menu.getClientRects().length > 0) menu.focus();
  else focusCalendarItem(itemId);
}

/**
 * "Swap…": pick a library workout to take this workout's place, on the same day, for the same client. One tap swaps
 * it (the caller saves it), like a day's "+". The same list as "+ Add workout" (Recent, Most used, search). Where the
 * page has no library loaded (the Overview's Today card) it is read when the window opens.
 */
export function SwapDialog({
  entry,
  clientName,
  library: given,
  hints: givenHints,
  onPick,
  onClose,
}: {
  entry: CalendarEntry;
  clientName: string;
  library?: readonly ChoiceWorkout[] | undefined;
  hints?: WorkoutHints | undefined;
  onPick: (workout: ChoiceWorkout) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const picked = useRef(false);
  const [loaded, setLoaded] = useState<{ library: readonly ChoiceWorkout[]; hints?: WorkoutHints } | 'failed' | null>(null);
  useEffect(() => {
    if (given) return;
    let live = true;
    swapChoices()
      .then((c) => live && setLoaded(c))
      .catch(() => live && setLoaded('failed'));
    return () => {
      live = false;
    };
  }, [given]);
  // The menu that opened this is gone: back to the card's ⋯.
  useEffect(
    () => () => {
      requestAnimationFrame(() => focusItemMenu(entry.id));
    },
    [entry.id],
  );

  const choices = given ? { library: given, hints: givenHints } : loaded !== 'failed' && loaded ? loaded : null;
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`swap-${entry.id}`}
      title={`Swap ${entry.name}`}
      titleSafe
      subtitle={`${clientName} · ${formatShortDay(entry.date)}`}
      onClose={onClose}
      noKeyboardOnTouch
      fullScreenOnPhone
      footer={
        <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()}>
          Cancel
        </Button>
      }
    >
      {loaded === 'failed' ? (
        <ErrorText code="swap_load_failed" />
      ) : !choices ? (
        <p className={styles.dialogBody} aria-busy="true">
          Loading your workouts…
        </p>
      ) : (
        <>
          {choices.library.length > 0 ? (
            <p className={styles.caption}>
              Tap a workout to replace this one on the same day. This workout&rsquo;s exercises and changes are removed, and
              this can&rsquo;t be undone.
            </p>
          ) : null}
          <WorkoutChoices
            library={choices.library}
            {...(choices.hints ? { hints: choices.hints } : {})}
            listClassName={page.dialogList}
            onPick={(w) => {
              if (picked.current) return;
              picked.current = true;
              // Its step of history goes first, then the caller swaps it.
              void dialogRef.current?.close().then(() => onPick(w));
            }}
          />
        </>
      )}
    </AdaptiveDialog>
  );
}

/**
 * Whether "Swap…" is offered: a planned workout nobody has started. Not a done one (its log was done against it), one
 * in progress (the client or coach is training it now), one the client added themselves, or one the client already
 * did something else instead of. The database refuses those too (swap_client_workout).
 */
export function canSwap(item: Pick<CalendarItem, 'logId' | 'inProgress' | 'addedByClient' | 'swapped'>): boolean {
  return !item.logId && !item.inProgress && !item.addedByClient && !item.swapped;
}
