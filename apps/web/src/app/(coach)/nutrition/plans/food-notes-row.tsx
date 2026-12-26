'use client';

import { useRef, useState } from 'react';
import { AdaptiveDialog, ErrorText, SHEET_MEDIA } from '@/components/ui';
import { foodNotesCard } from '@/lib/food-notes-view';
import type { FoodNotesData } from '@/lib/nutrition';
import { cx } from '@/components/ui/cx';
import { markFoodNotesSeen } from '../../clients/[clientId]/nutrition-tab/food-notes-actions';
import styles from './plans.module.css';

const short = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const join = (l: { items: string[]; own: string[] }) => [...l.items, ...l.own].join(', ');

function Answers({ notes, footnoteWho }: { notes: FoodNotesData; footnoteWho?: string }) {
  return (
    <>
      <dl className={styles.noteList}>
        {foodNotesCard(notes.row).map((l) => (
          <div key={l.label} className={styles.noteRow}>
            <dt className={styles.label}>{l.label}</dt>
            <dd className={styles.noteVal}>
              {l.label === 'Can’t eat' && l.items.length + l.own.length > 0 ? <svg viewBox="0 0 24 24" aria-hidden="true" className={cx(styles.msgIcon, styles.noteWarnIcon)}><path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1" /></svg> : null}
              {l.items.length + l.own.length === 0 ? '—' : null}
              {l.items.length > 0 ? l.items.join(', ') : null}
              {l.own.length > 0 ? <>{l.items.length > 0 ? ', ' : ''}{l.own.join(', ')} <span className={cx(styles.hint, styles.ownWords)}>(own words)</span></> : null}
            </dd>
          </div>
        ))}
      </dl>
      {footnoteWho ? <p className={cx(styles.hint, styles.notesFoot)}>What {footnoteWho} sent from the app (Food › Food notes). Read only: the answers never change a plan on their own.</p> : null}
    </>
  );
}

/**
 * The Food notes row of the calories card (Version 24, frames 11 and 16). iPad: "See all" opens the answers in place
 * and "Hide" closes them; phone: they open in a full-screen sheet. Opening them marks them seen (answer 11).
 * `notes` undefined = still loading (nothing shown), null = the client has sent none, 'failed' = could not be loaded (the line
 * says so and offers Try again, so a missing allergy is never silent).
 */
export function FoodNotesRow({ clientId, who, notes, named = false, onRetry }: { clientId: string; who: string; notes: FoodNotesData | null | undefined | 'failed'; onRetry?: () => void; /** 2 or more clients: one row each, "Food notes · Priya" (frame 11d). */ named?: boolean }) {
  const label = named ? `Food notes · ${who}` : 'Food notes';
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const marked = useRef<string | null>(null);
  if (notes === undefined) return null;
  if (notes === 'failed') {
    return (
      <div className={styles.notesRow} data-testid="food-notes-failed">
        <span className={styles.label}>{label}</span>
        <ErrorText code="food_notes_load_failed" />
        {onRetry ? <button type="button" className={styles.link} onClick={onRetry} data-testid="food-notes-retry">Try again</button> : null}
      </div>
    );
  }
  if (notes === null) {
    return <div className={styles.notesRow} data-testid="food-notes"><span className={cx(styles.label, styles.nlab)}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.statIcon}><path d="M7 3v18M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3M17 3c-2 1.5-3 4-3 7.5h3M17 3v18" /></svg>{label}</span><span className={styles.noteVals}><span className={cx(styles.noteVal, styles.noteNone)}>{who} has not sent food notes yet</span></span></div>;
  }
  const [diet, cannot] = foodNotesCard(notes.row);
  const dietText = diet ? join(diet) : '';
  const cannotText = cannot ? join(cannot) : '';
  const show = () => {
    if (marked.current !== `${clientId}:${notes.updatedAt}`) {
      marked.current = `${clientId}:${notes.updatedAt}`;
      void markFoodNotesSeen(clientId, notes.updatedAt).catch(() => undefined);
    }
    if (typeof window !== 'undefined' && window.matchMedia(SHEET_MEDIA).matches) setSheet(true);
    else setOpen(true);
  };
  return (
    <>
      <div className={cx(styles.notesRow, open && styles.notesRowOpen)} data-testid="food-notes">
        <span className={cx(styles.label, styles.nlab)}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.statIcon}><path d="M7 3v18M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3M17 3c-2 1.5-3 4-3 7.5h3M17 3v18" /></svg>{label}</span>
        {open ? (
          <>
            <span className={styles.hint}>Updated {short(notes.updatedAt)} · opened by you now</span>
            <button type="button" className={styles.link} onClick={() => setOpen(false)} data-testid="food-notes-hide">Hide <span aria-hidden="true">⌃</span></button>
          </>
        ) : (
          <>
            <span className={styles.noteVals}>
              {dietText ? <span className={styles.noteVal}>{dietText}</span> : null}
              {cannotText ? <span className={styles.noteCant}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.msgIcon}><path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1" /></svg>Can’t eat {cannotText}</span> : null}
            </span>
            <button type="button" className={cx(styles.link, styles.seeAll)} onClick={show} data-testid="food-notes-open">See all<svg viewBox="0 0 24 24" aria-hidden="true" className={styles.chevR}><path d="m9 6 6 6-6 6" /></svg></button>
          </>
        )}
      </div>
      {open ? <Answers notes={notes} /> : null}
      {sheet ? (
        <AdaptiveDialog historyId="meal-plan-food-notes" title="Food notes" titleSafe className={styles.notesDialog ?? ""} onClose={() => setSheet(false)} fullScreenOnPhone>
          <p className={styles.hint}>Updated {short(notes.updatedAt)} · opened by you now</p>
          <Answers notes={notes} footnoteWho={who} />
        </AdaptiveDialog>
      ) : null}
    </>
  );
}
