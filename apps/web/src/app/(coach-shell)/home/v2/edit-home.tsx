'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ALWAYS_SHOWN, DEFAULT_LAYOUT, SECTION_INFO, moveSection, toggleKey, type HomeLayout, type SectionKey } from '@/lib/home-v2/layout';
import type { ErrorCode } from '@caltracker/shared';
import { ErrorText } from '@/components/ui';
import styles from './v2.module.css';

const Grip = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {[6, 12, 18].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
  </svg>
);
const ResetIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

type Drag = { key: SectionKey; pointerId: number; to: number };

/**
 * Edit Home: every section in the coach's order, each with a drag handle and (except Search) a Shown switch.
 * Drag: press the handle and move; a line shows where it lands. Keyboard: focus a handle, Space or Enter picks the
 * section up, ↑ / ↓ move it, Space or Enter drops it, Esc puts it back. Reset to default and Done (which saves).
 */
export function EditHome({ layout, onDone, saving, error }: { layout: HomeLayout; onDone: (l: HomeLayout) => void; saving: boolean; error: ErrorCode | null }) {
  const [order, setOrder] = useState<SectionKey[]>(layout.order);
  const [hidden, setHidden] = useState<SectionKey[]>(layout.hidden);
  const [collapsed, setCollapsed] = useState<SectionKey[]>(layout.collapsed);
  const [picked, setPicked] = useState<{ key: SectionKey; from: SectionKey[] } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [said, setSaid] = useState('');
  const rows = useRef(new Map<SectionKey, HTMLLIElement>());
  const handles = useRef(new Map<SectionKey, HTMLButtonElement>());
  const heading = useRef<HTMLHeadingElement>(null);
  // Opening Edit Home replaces Home (its Edit Home button is gone): focus starts on this screen's heading.
  useEffect(() => heading.current?.focus(), []);

  const place = (key: SectionKey, list = order) => `${SECTION_INFO[key].title}, ${list.indexOf(key) + 1} of ${list.length}`;
  const focusHandle = (key: SectionKey) => requestAnimationFrame(() => handles.current.get(key)?.focus());

  const onHandleKey = (key: SectionKey, e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (picked) {
        // Space on any handle drops the section that is picked up (focus may have moved to another handle meanwhile):
        // it stays where it was moved, and is the one announced.
        setPicked(null);
        setSaid(`Dropped ${place(picked.key)}.`);
        if (picked.key !== key) focusHandle(picked.key);
      } else {
        setPicked({ key, from: order });
        setSaid(`Picked up ${place(key)}. Use the up and down arrows to move it, Space to drop it, Escape to cancel.`);
      }
    } else if (picked && picked.key === key && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const next = moveSection(order, key, e.key === 'ArrowUp' ? -1 : 1);
      setOrder(next);
      setSaid(`Moved to ${next.indexOf(key) + 1} of ${next.length}.`);
      focusHandle(key);
    } else if (picked && e.key === 'Escape') {
      e.preventDefault();
      setOrder(picked.from);
      setPicked(null);
      setSaid(`Cancelled. ${place(picked.key, picked.from)}.`);
      if (picked.key !== key) focusHandle(picked.key);
    }
  };

  // Where a pointer at clientY would drop the section: the index among the other rows.
  const indexAt = (key: SectionKey, clientY: number) => {
    const others = order.filter((k) => k !== key);
    let to = others.length;
    for (let i = 0; i < others.length; i += 1) {
      const r = rows.current.get(others[i]!)?.getBoundingClientRect();
      if (r && clientY < r.top + r.height / 2) {
        to = i;
        break;
      }
    }
    return to;
  };
  const onPointerDown = (key: SectionKey, e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setPicked(null);
    setDrag({ key, pointerId: e.pointerId, to: order.indexOf(key) });
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const to = indexAt(drag.key, e.clientY);
    if (to !== drag.to) setDrag({ ...drag, to });
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const next = moveSection(order, drag.key, { to: drag.to });
    setOrder(next);
    setDrag(null);
    setSaid(`Moved ${place(drag.key, next)}.`);
  };

  // The drop line: on the row the dragged section lands before, or after the last one.
  const dropOf = (key: SectionKey): 'before' | 'after' | undefined => {
    if (!drag || key === drag.key) return undefined;
    const others = order.filter((k) => k !== drag.key);
    if (drag.to === order.indexOf(drag.key)) return undefined;
    if (others[drag.to] === key) return 'before';
    return drag.to === others.length && others.at(-1) === key ? 'after' : undefined;
  };

  return (
    <div className={styles.edit} data-edit-home="">
      <div className={styles.editHead}>
        <h1 ref={heading} tabIndex={-1} className={styles.editTitle}>
          Edit Home
        </h1>
        <button
          aria-label="Reset to default"
          type="button"
          className={styles.editButton}
          onClick={() => {
            setOrder(DEFAULT_LAYOUT.order);
            setHidden([]);
            setCollapsed([]);
            setPicked(null);
            setSaid('Back to the default order, every section shown and open.');
          }}
        >
          <ResetIcon />
          <span className={styles.resetLong}>Reset to default</span>
          <span className={styles.resetShort}>Reset</span>
        </button>
        <button type="button" className={styles.doneButton} disabled={saving} onClick={() => onDone({ ...layout, order, hidden, collapsed: collapsed.filter((k) => !hidden.includes(k)) })}>
          {saving ? 'Saving…' : 'Done'}
        </button>
      </div>
      <p className={styles.editHint}>
        Drag ⠿ to move a section<span className={styles.keyboardHint}>, or focus it and press Space, then ↑ ↓</span>. Switch one off to hide it.
      </p>
      {error ? <ErrorText code={error} /> : null}
      <ul className={styles.editList} aria-label="Home sections">
        {order.map((key) => {
          const info = SECTION_INFO[key];
          const shown = !hidden.includes(key);
          return (
            <li
              key={key}
              ref={(el) => {
                if (el) rows.current.set(key, el);
                else rows.current.delete(key);
              }}
              className={styles.editRow}
              data-edit-row={key}
              data-dragging={drag?.key === key ? '' : undefined}
              data-picked={picked?.key === key ? '' : undefined}
              data-drop={dropOf(key)}
            >
              <button
                type="button"
                ref={(el) => {
                  if (el) handles.current.set(key, el);
                  else handles.current.delete(key);
                }}
                className={styles.handle}
                aria-label={`Move ${info.title}`}
                aria-describedby="edit-home-hint"
                aria-pressed={picked?.key === key}
                onKeyDown={(e) => onHandleKey(key, e)}
                onPointerDown={(e) => onPointerDown(key, e)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
              >
                <Grip />
              </button>
              <span className={styles.editWho}>
                <span className={styles.editName}>{info.title}</span>
                <span className={styles.editSub}>{info.sub}</span>
              </span>
              {ALWAYS_SHOWN.has(key) ? (
                <span className={styles.always}>Always shown</span>
              ) : (
                <label className={styles.switchLabel}>
                  {shown ? 'Shown' : 'Hidden'}
                  <input
                    type="checkbox"
                    role="switch"
                    className={styles.switch}
                    checked={shown}
                    aria-label={`Show ${info.title}`}
                    onChange={() => setHidden((h) => toggleKey(h, key))}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <p id="edit-home-hint" className={styles.srOnly}>
        Space or Enter picks the section up; the up and down arrows move it; Space drops it; Escape cancels.
      </p>
      <p aria-live="polite" className={styles.srOnly}>
        {said}
      </p>
    </div>
  );
}
