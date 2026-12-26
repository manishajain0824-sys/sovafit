'use client';

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { blockMarks, canStepEntry, entrySections, moveBlockEntry, moveSectionEntry, stepEntry, type BlockKind, type ReorderEntry } from '@caltracker/shared';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from './builder.module.css';

export type ReorderItem = {
  id: string;
  kind: BlockKind;
  /** "Superset" for a superset, "Pick one" for a pick-one group, else null. */
  tag: string | null;
  names: string[];
};

/**
 * What the coach is moving (coach feedback, 8 Dec: a heading dragged on its own looked like it left its exercises
 * behind). "sections": only headings move, each carrying its exercises, which sit indented under it with no handle.
 * "exercises": only exercises move, one at a time (past a heading it joins that section); headings stay put.
 */
export type ReorderMode = 'sections' | 'exercises';

/** How long neighbours take to slide into their new places, and the dropped row to settle (ms). */
const SLIDE_MS = 180;
const DROP_MS = 160;
const LIFT = 'scale(1.03)';

const stillMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A light tap where the device has one (Android Chrome; iOS Safari has no vibrate and ignores it). */
const tick = () => {
  try {
    navigator.vibrate?.(10);
  } catch {
    // Some browsers throw when vibration is blocked; it's only a nicety.
  }
};

/** A row's top and height inside the list (layout only: the slide and lift transforms don't count). */
const box = (el: HTMLElement) => ({ top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight });

/**
 * "Reorder": one list of section headings and exercises (approved builder board, 29 Nov). With 2+ sections the coach
 * picks what moves (ReorderMode): "Whole sections" (the default: a heading carries its exercises, shown indented under
 * it) or "Single exercises" (an exercise, a superset or pick-one group moving as one, dragged or stepped past a heading
 * joins that section, and above the first heading it has no section). Drag a row by its handle (mouse, finger or pen)
 * or use ↑ and ↓. The lifted row grows a little and follows the finger, the others slide aside (FLIP), and it eases
 * into place on drop; a light vibration marks pick-up and drop where supported. Reduced motion: no movement, rows just
 * swap. Each row shows the builder's badge (1, then a superset's 1, 2 on their colours). Cancel (or ×, Back) leaves
 * the workout as it was, asking first once something moved; Done applies the new order (applyReorder: a section left
 * with no exercises goes).
 */
export function ReorderDialog({
  initial,
  blocks,
  sections,
  initialMode,
  onDone,
  onClose,
}: {
  /** The list as it stands (reorderEntries). */
  initial: readonly ReorderEntry[];
  blocks: ReadonlyMap<string, ReorderItem>;
  sections: ReadonlyArray<{ id: string; name: string }>;
  /** Which choice is picked when it opens; by default whole sections once there are 2 or more to move. */
  initialMode?: ReorderMode | undefined;
  onDone: (entries: ReorderEntry[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [start] = useState(() => [...initial]);
  const [order, setOrder] = useState<ReorderEntry[]>(start);
  // Moving a section only means something with another section to swap with.
  const canChoose = start.filter((e) => e.kind === 'section').length >= 2;
  const [picked, setPicked] = useState<ReorderMode>(() => initialMode ?? (canChoose ? 'sections' : 'exercises'));
  const mode: ReorderMode = canChoose ? picked : 'exercises';
  const dirty = order.map((e) => e.id).join() !== start.map((e) => e.id).join();
  // The builder's own badges (1, a superset's 1 and 2 in colour, 3…) for the order as it stands, so they follow each move.
  const blockOrder = order.flatMap((e) => (e.kind === 'block' && blocks.has(e.id) ? [blocks.get(e.id)!] : []));
  const flatBadges = blockMarks(blockOrder.map((x) => ({ kind: x.kind, exercises: x.names })));
  const badgeOf = new Map(blockOrder.map((x, i) => [x.id, flatBadges[i]!]));
  const sectionOf = entrySections(order);
  // Sections that had exercises when the window opened: one left with none now goes on Done.
  const [hadBlocks] = useState(() => new Set([...entrySections(start).values()]));
  const sectionName = new Map(sections.map((s) => [s.id, s.name]));
  // The row (an exercise) or section (heading and its exercises) being dragged.
  const [dragging, setDragging] = useState<ReorderEntry | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  // The drag in progress: what is lifted, where the finger grabbed it (px from its top) and the finger's last y.
  const drag = useRef<{ entry: ReorderEntry; grab: number; y: number } | null>(null);
  // Each row's top on screen just before the order changed (mid-slide too), for the FLIP slide.
  const before = useRef<Map<string, number> | null>(null);
  // The ↑ / ↓ just pressed (its name): it keeps focus as its row moves, or hands it to the other arrow once it can't move.
  const refocus = useRef<string | null>(null);

  const rows = () => [...(list.current?.children ?? [])] as HTMLElement[];
  /** The rows a drag lifts: an exercise's own, or a heading's and every row under it up to the next heading. */
  const lifted = (entry: ReorderEntry): HTMLElement[] => {
    const all = rows();
    const at = all.findIndex((el) => el.dataset.id === entry.id);
    if (at < 0) return [];
    if (entry.kind === 'block') return [all[at]!];
    const out = [all[at]!];
    for (let i = at + 1; i < all.length && all[i]!.dataset.kind !== 'section'; i += 1) out.push(all[i]!);
    return out;
  };

  /** Keeps the lifted rows under the finger: their natural place plus whatever the finger moved past it. */
  const follow = () => {
    const d = drag.current;
    const el = list.current;
    if (!d || !el || stillMotion()) return;
    const group = lifted(d.entry);
    if (group.length === 0) return;
    const delta = d.y - d.grab - (el.getBoundingClientRect().top + group[0]!.offsetTop);
    for (const row of group) row.style.transform = `translateY(${delta}px)${d.entry.kind === 'block' ? ` ${LIFT}` : ''}`;
  };

  const remember = () => {
    before.current = new Map(rows().map((el) => [el.dataset.id ?? '', el.getBoundingClientRect().top]));
  };

  /** Applies a move to the list (by id, so moves that come faster than renders still land right). */
  const apply = (fn: (o: ReorderEntry[]) => ReorderEntry[]) => {
    remember();
    setOrder((o) => {
      const next = fn(o);
      return next.map((e) => e.id).join() === o.map((e) => e.id).join() ? o : next;
    });
  };

  // After a move: the rows that changed place slide from where they were (transform only, so nothing reflows), and
  // the lifted rows stay under the finger. With reduced motion everything just jumps.
  useLayoutEffect(() => {
    const label = refocus.current;
    refocus.current = null;
    // By the row's id and direction, not the label: two rows can share a name (the same exercise twice).
    const pressed = label === null ? undefined : [...(list.current?.querySelectorAll<HTMLButtonElement>('button[data-refocus]') ?? [])].find((b) => b.dataset.refocus === label);
    if (pressed) {
      const other = [...(pressed.parentElement?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((x) => x !== pressed && !x.disabled);
      const target = pressed.disabled ? other : pressed;
      if (target && document.activeElement !== target) target.focus();
    }
    const old = before.current;
    before.current = null;
    if (!old) return;
    follow();
    if (stillMotion()) return;
    const held = new Set(drag.current ? lifted(drag.current.entry) : []);
    for (const el of rows()) {
      const was = old.get(el.dataset.id ?? '');
      if (was === undefined || held.has(el)) continue;
      el.style.transition = 'none';
      el.style.transform = '';
      const delta = was - el.getBoundingClientRect().top;
      if (Math.abs(delta) < 0.5) continue;
      el.style.transform = `translateY(${delta}px)`;
      // Commit the start position before turning the transition on.
      el.getBoundingClientRect();
      el.style.transition = `transform ${SLIDE_MS}ms ease`;
      el.style.transform = '';
    }
    // follow() and lifted() only read refs and the DOM; the slide runs once per new order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  // The drag follows the pointer on the whole window: the row (and its handle) moves in the list as it is dragged,
  // which can drop a pointer capture on the handle.
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);

  const onDown = (entry: ReorderEntry) => (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    endDrag.current?.();
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId === e.pointerId) onDrag(entry, ev.clientY);
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      endDrag.current?.();
      onUp(entry);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    endDrag.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      endDrag.current = null;
    };
    const group = lifted(entry);
    drag.current = { entry, grab: group[0] ? e.clientY - group[0].getBoundingClientRect().top : 0, y: e.clientY };
    if (!stillMotion()) {
      for (const row of group) {
        row.style.transition = `transform ${DROP_MS}ms ease-out, box-shadow ${DROP_MS}ms ease-out`;
        if (entry.kind === 'block') row.style.transform = LIFT;
      }
    }
    tick();
    setDragging(entry);
  };

  const onDrag = (entry: ReorderEntry, y: number) => {
    const d = drag.current;
    const el = list.current;
    if (!d || d.entry.id !== entry.id || !el) return;
    d.y = y;
    const group = lifted(entry);
    if (group.length === 0) return;
    for (const row of group) row.style.transition = 'box-shadow 120ms ease-out';
    follow();
    const top = group[0]!.offsetTop;
    const height = box(group[group.length - 1]!).bottom - top;
    // The lifted rows' middle, where the finger has them now.
    const middle = y - d.grab - el.getBoundingClientRect().top + height / 2;
    const held = new Set(group);
    const others = rows().filter((row) => !held.has(row));
    if (entry.kind === 'block') {
      // Its new place: how many of the other rows (headings too) have their middle above the lifted row's middle.
      const to = others.filter((row) => (row.offsetTop + box(row).bottom) / 2 < middle).length;
      if (to !== rows().indexOf(group[0]!)) apply((o) => moveBlockEntry(o, entry.id, to));
      return;
    }
    // A section: its new place among the other sections, each measured from its heading to its last exercise.
    const spans: Array<{ top: number; bottom: number }> = [];
    for (const row of others) {
      if (row.dataset.kind === 'section') spans.push(box(row));
      else if (spans.length > 0) spans[spans.length - 1]!.bottom = box(row).bottom;
    }
    const to = spans.filter((s) => (s.top + s.bottom) / 2 < middle).length;
    const now = rows().filter((row) => row.dataset.kind === 'section').indexOf(group[0]!);
    if (to !== now) apply((o) => moveSectionEntry(o, entry.id, to));
  };

  const onUp = (entry: ReorderEntry) => {
    drag.current = null;
    for (const row of lifted(entry)) {
      // The rows ease down into their slot.
      row.style.transition = stillMotion() ? 'none' : `transform ${DROP_MS}ms ease-out, box-shadow ${DROP_MS}ms ease-out`;
      row.style.transform = '';
    }
    tick();
    setDragging(null);
  };

  const isLifted = (entry: ReorderEntry) =>
    dragging !== null &&
    (dragging.id === entry.id || (dragging.kind === 'section' && entry.kind === 'block' && sectionOf.get(entry.id) === dragging.id));

  const step = (entry: ReorderEntry, delta: -1 | 1) => {
    refocus.current = `${entry.kind}:${entry.id}:${delta}`;
    apply((o) => stepEntry(o, entry, delta));
  };

  const arrows = (entry: ReorderEntry, name: string) => (
    <>
      <button type="button" className={styles.reorderArrow} aria-label={`Move ${name} up`} data-refocus={`${entry.kind}:${entry.id}:-1`} disabled={!canStepEntry(order, entry, -1)} onClick={() => step(entry, -1)}>
        <span aria-hidden="true">↑</span>
      </button>
      <button type="button" className={styles.reorderArrow} aria-label={`Move ${name} down`} data-refocus={`${entry.kind}:${entry.id}:1`} disabled={!canStepEntry(order, entry, 1)} onClick={() => step(entry, 1)}>
        <span aria-hidden="true">↓</span>
      </button>
    </>
  );

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="reorder"
      title="Reorder"
      titleSafe
      subtitle={mode === 'sections' ? 'Drag a section: its exercises move with it.' : 'Drag an exercise: past a heading it joins that section.'}
      onClose={onClose}
      dirty={dirty}
      noKeyboardOnTouch
      fullScreenOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onDone(order);
              void ref.current?.close();
            }}
            data-ph-capture-attribute-label="workout_reorder_done"
            phSafe
          >
            Done
          </Button>
        </>
      }
    >
      <div className={styles.reorderBody}>
        {canChoose ? (
          <div role="radiogroup" aria-label="Move" className={styles.reorderModes}>
            {(
              [
                ['sections', 'Whole sections'],
                ['exercises', 'Single exercises'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                // Roving focus: only the picked choice is a tab stop (and where the window puts focus on open); ← / → switch.
                tabIndex={mode === value ? 0 : -1}
                // The window opens with focus on the picked choice, never the other (AdaptiveDialog looks for [autofocus]).
                ref={(el) => {
                  el?.toggleAttribute('autofocus', mode === value);
                }}
                onKeyDown={(e) => {
                  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || drag.current) return;
                  e.preventDefault();
                  const next: ReorderMode = mode === 'sections' ? 'exercises' : 'sections';
                  setPicked(next);
                  const group = e.currentTarget.parentElement;
                  requestAnimationFrame(() => group?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
                }}
                className={styles.reorderMode}
                data-ph-capture-attribute-label={`workout_reorder_mode_${value}`}
                onClick={() => {
                  if (drag.current) return;
                  setPicked(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        <ol className={styles.reorderList} ref={list}>
          {order.map((entry) => {
            if (entry.kind === 'section') {
              const name = sectionName.get(entry.id) ?? '';
              const emptied = hadBlocks.has(entry.id) && ![...sectionOf.values()].includes(entry.id);
              const count = [...sectionOf].reduce((n, [id, s]) => (s === entry.id ? n + (blocks.get(id)?.names.length ?? 0) : n), 0);
              const movable = mode === 'sections';
              return (
                <li
                  key={entry.id}
                  data-id={entry.id}
                  data-kind="section"
                  data-fixed={movable ? undefined : ''}
                  className={cx(styles.reorderItem, styles.reorderHeading, isLifted(entry) && styles.reorderDragging)}
                >
                  {movable ? (
                    <span className={styles.reorderHandle} data-no-sheet-pull="" aria-hidden="true" onPointerDown={onDown(entry)}>
                      ⠿
                    </span>
                  ) : null}
                  <span className={styles.reorderNames}>
                    <h3 className={styles.reorderSection}>{name}</h3>
                    {movable && !emptied ? (
                      <span className={styles.reorderEmpty}>
                        {count === 0 ? 'No exercises yet' : count === 1 ? '1 exercise moves with it' : `${count} exercises move with it`}
                      </span>
                    ) : null}
                    {emptied ? <span className={styles.reorderEmpty}>No exercises left: this section goes when you press Done.</span> : null}
                  </span>
                  {movable ? arrows(entry, count === 0 ? `section ${name}` : `section ${name} and its ${count === 1 ? '1 exercise' : `${count} exercises`}`) : null}
                </li>
              );
            }
            const item = blocks.get(entry.id);
            if (!item) return null;
            const name = item.tag ? `${item.tag}: ${item.names.join(', ')}` : item.names.join(', ');
            const movable = mode === 'exercises';
            // In "Whole sections" an exercise is shown as part of its section (or, with none, stays at the top).
            const member = !movable && (sectionOf.get(entry.id) ?? null) !== null;
            return (
              <li
                key={entry.id}
                data-id={entry.id}
                data-kind="block"
                className={cx(styles.reorderItem, isLifted(entry) && styles.reorderDragging)}
                data-superset={item.kind === 'superset' ? '' : undefined}
                data-member={member ? '' : undefined}
                data-fixed={movable ? undefined : ''}
              >
                {movable ? (
                  <span className={styles.reorderHandle} data-no-sheet-pull="" aria-hidden="true" onPointerDown={onDown(entry)}>
                    ⠿
                  </span>
                ) : null}
                <span className={styles.reorderNames}>
                  {item.tag ? <span className={styles.reorderTag}>{item.tag}</span> : null}
                  {item.names.map((n, k) => (
                    <span key={k} className={styles.reorderName}>
                      <span
                        className={styles.blockNumber}
                        data-superset={item.kind === 'superset' ? '' : undefined}
                        data-tone={badgeOf.get(item.id)?.[k]?.tone ?? undefined}
                        aria-hidden="true"
                      >
                        {badgeOf.get(item.id)?.[k]?.text ?? ''}
                      </span>
                      {n}
                    </span>
                  ))}
                </span>
                {movable ? arrows(entry, name) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </AdaptiveDialog>
  );
}
