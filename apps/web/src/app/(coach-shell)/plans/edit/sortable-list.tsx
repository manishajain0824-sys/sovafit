'use client';

import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import type { ReactNode } from 'react';
import { cx } from '@/components/ui/cx';
import styles from './editor.module.css';

/** What a row gets to draw: the drag handle, and the keyboard / button alternative to dragging. */
export type RowControls = { handle: ReactNode; moveUp: ReactNode; moveDown: ReactNode };

function Row({ id, index, count, name, onMove, children }: { id: string; index: number; count: number; name: string; onMove: (from: number, to: number) => void; children: (c: RowControls) => ReactNode }) {
  const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, transform: t, isDragging } = useDraggable({ id });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id });
  const set = (el: HTMLElement | null) => {
    setDragRef(el);
    setDropRef(el);
  };
  const controls: RowControls = {
    handle: (
      <button type="button" ref={setActivatorNodeRef} className={styles.handle} aria-label={`Drag ${name}`} {...attributes} {...listeners}>
        <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true" fill="currentColor">
          {[3, 9, 15].flatMap((y) => [3.5, 10.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
        </svg>
      </button>
    ),
    moveUp: (
      <button type="button" className={styles.iconBtn} aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(index, index - 1)}>
        ↑
      </button>
    ),
    moveDown: (
      <button type="button" className={styles.iconBtn} aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => onMove(index, index + 1)}>
        ↓
      </button>
    ),
  };
  return (
    <li ref={set} className={cx(styles.row, isDragging && styles.dragging, isOver && !isDragging && styles.over)} style={t ? { transform: `translate3d(${t.x}px, ${t.y}px, 0)` } : undefined}>
      {children(controls)}
    </li>
  );
}

/** A reorderable list: drag by the handle (mouse, touch, keyboard via dnd-kit), or use the move up / down buttons. */
export function SortableList({ items, onMove, label, nameOf, children }: { items: { id: string }[]; onMove: (from: number, to: number) => void; label: string; nameOf: (index: number) => string; children: (index: number, c: RowControls) => ReactNode }) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.over.id === e.active.id) return;
    const from = items.findIndex((i) => i.id === e.active.id);
    const to = items.findIndex((i) => i.id === e.over!.id);
    if (from >= 0 && to >= 0) onMove(from, to);
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <ul className={styles.list} aria-label={label}>
        {items.map((item, i) => (
          <Row key={item.id} id={item.id} index={i} count={items.length} name={nameOf(i)} onMove={onMove}>
            {(c) => children(i, c)}
          </Row>
        ))}
      </ul>
    </DndContext>
  );
}
