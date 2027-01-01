'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  amrapOnlyText,
  isBlockDone,
  logSetCount,
  needsPick,
  sectionRuns,
  setRangeNumber,
  substituteCountLabel,
  type LogBlockDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { AdaptiveDialog, SHEET_MEDIA, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useBackLayer } from '@/lib/open-layer';
import { useMediaQuery } from '@/lib/use-media-query';
import styles from './session.module.css';

/** "1 sub" for a page in the exercise list: the substitutes of its exercises; null for none. */
function blockSubLabel(block: LogBlockDoc): string | null {
  return substituteCountLabel({ substituteOptions: block.exercises.flatMap((e) => e.substituteOptions) });
}

/** A page's name in the list: the exercise, the superset's exercises, or the pick-one group's pick. */
export function pageName(block: LogBlockDoc): string {
  if (block.kind === 'choice') {
    const picked = block.exercises.find((e) => e.id === block.pickedExerciseId);
    return picked ? picked.exerciseName : `Pick one: ${block.exercises.map((e) => e.exerciseName).join(' / ')}`;
  }
  return block.exercises.map((e) => e.exerciseName).join(' + ');
}

/** The rows: section names, then each page with its sets done ("2/3"), a ✓ when done and the "1 sub" chip. */
function ExerciseRows({ log, page, onJump, currentRef }: { log: WorkoutLogDoc; page: number; onJump: (i: number) => void; currentRef?: React.Ref<HTMLButtonElement> }) {
  return (
    <div className={styles.menuRuns}>
      {sectionRuns(log.blocks, log.sections).map((run) => (
        <div key={run.blockIndexes[0]} className={styles.navRun}>
          {run.section ? <p className={styles.navSection}>{run.section.name}</p> : null}
          <ul className={styles.navList}>
            {run.blockIndexes.map((bi) => {
              const b = log.blocks[bi]!;
              const done = isBlockDone(b);
              const subs = blockSubLabel(b);
              const count = logSetCount({ blocks: [b] });
              const amrap = amrapOnlyText({ blocks: [b] });
              const current = bi === page;
              return (
                <li key={b.id}>
                  <button
                    ref={current ? currentRef : undefined}
                    type="button"
                    className={cx(styles.navItem, current && styles.navItemActive)}
                    aria-current={current ? 'step' : undefined}
                    onClick={() => onJump(bi)}
                  >
                    <span className={cx(styles.navCheck, done && styles.navCheckDone)} aria-hidden="true">
                      {done ? '✓' : ''}
                    </span>
                    <span className={styles.navName}>{pageName(b)}</span>
                    {subs ? <span className={styles.subChip}>{subs}</span> : null}
                    {amrap !== null ? (
                      <span className={styles.navCount}>{amrap}</span>
                    ) : needsPick(b) ? null : (
                      <span className={styles.navCount}>
                        {count.done}/{setRangeNumber(count.total)}
                        <span className={styles.srOnly}> sets done{done ? ', finished' : ''}</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * "Exercises · 1 of 4 ▾" next to the workout's title (approved mockup B / I2): the list of the session's pages, to jump
 * to any of them. iPad and desktop: a popover under the button (a tap outside, Esc or Back closes it). iPhone: a bottom
 * sheet.
 */
export function ExercisesMenu({ log, page, onJump }: { log: WorkoutLogDoc; page: number; onJump: (i: number) => void }) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery(SHEET_MEDIA);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const currentRow = useRef<HTMLButtonElement>(null);
  const sheet = useRef<AdaptiveDialogHandle>(null);
  const popId = useId();
  const popover = open && !phone;
  const where = `${page + 1} of ${log.blocks.length}`;
  useBackLayer(popover, () => setOpen(false));

  useEffect(() => {
    if (!popover) return;
    currentRow.current?.focus();
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    // Tabbing (or a screen reader moving) out of the button and the list closes it too. Not focus going to something
    // around the list: Safari (iPad and Mac) never focuses a button that is tapped or clicked, it focuses the nearest
    // focusable element around it instead (the page's <main tabindex="-1">), before the click. Closing then took the
    // row away before its click landed, so a tapped exercise never opened (head coach, iPad, 5 Dec). A tap outside
    // the list closes it through `outside`.
    const away = (e: FocusEvent) => {
      const to = e.relatedTarget;
      const box = wrap.current;
      if (to instanceof Node && box && !box.contains(to) && !to.contains(box)) setOpen(false);
    };
    const box = wrap.current;
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    box?.addEventListener('focusout', away);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
      box?.removeEventListener('focusout', away);
    };
  }, [popover]);

  // Pinned under the button (fixed, so it floats above the page and never makes it wider), kept inside the window.
  useLayoutEffect(() => {
    const el = pop.current;
    const anchor = button.current;
    if (!popover || !el || !anchor) return;
    const place = () => {
      const gutter = 16;
      const b = anchor.getBoundingClientRect();
      const width = el.getBoundingClientRect().width;
      const maxLeft = document.documentElement.clientWidth - gutter - width;
      el.style.top = `${b.bottom + 8}px`;
      el.style.left = `${Math.max(gutter, Math.min(b.left, maxLeft))}px`;
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [popover]);

  const jump = (i: number) => {
    onJump(i);
    if (phone) void sheet.current?.close();
    else setOpen(false);
  };

  return (
    <div ref={wrap} className={styles.menuWrap}>
      <button
        ref={button}
        type="button"
        className={styles.menuButton}
        aria-expanded={open}
        aria-controls={popover ? popId : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.menuLabel}>Exercises</span>
        <span className={styles.menuWhere}>· {where}</span>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {popover ? (
        <div ref={pop} id={popId} className={styles.menuPopover} role="dialog" aria-label="Exercises">
          <ExerciseRows log={log} page={page} onJump={jump} currentRef={currentRow} />
        </div>
      ) : null}
      {open && phone ? (
        <AdaptiveDialog ref={sheet} historyId="session-exercises" title={`Exercises · ${where}`} titleSafe noKeyboardOnTouch onClose={() => setOpen(false)}>
          <ExerciseRows log={log} page={page} onJump={jump} />
        </AdaptiveDialog>
      ) : null}
    </div>
  );
}
