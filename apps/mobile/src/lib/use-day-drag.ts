import { useEffect, useRef, useState } from 'react';
import { PanResponder } from 'react-native';
import type { IsoDate } from '@caltracker/shared';
import { createDayDrag, type DayDragHost, type Measurable } from './day-drag';

/**
 * Holding and dragging a day (day-drag.ts) for a component: the lifted day, the day it would trade with, and the handlers
 * for the view around the days (`panHandlers`) and for each day (`chipRef`, `pickUp` on long press, `letGo` on press out).
 * Always asks the latest props, and ends the drag when the component goes.
 */
export function useDayDrag(p: Omit<DayDragHost, 'chip' | 'onFrom' | 'onOver'>) {
  const [from, setFrom] = useState<IsoDate | null>(null);
  const [over, setOver] = useState<IsoDate | null>(null);
  const chips = useRef<Record<string, Measurable | null>>({});
  const live = useRef(p);
  live.current = p;

  const [made] = useState(() => {
    const drag = createDayDrag({
      days: () => live.current.days(),
      chip: (d) => chips.current[d] ?? null,
      bounds: () => live.current.bounds?.() ?? null,
      canLift: (d) => live.current.canLift(d),
      canDrop: (a, b) => live.current.canDrop(a, b),
      onFrom: setFrom,
      onOver: setOver,
      onMove: (dx, dy) => live.current.onMove?.(dx, dy),
      onReturn: (d) => live.current.onReturn?.(d),
      onDrop: (a, b) => live.current.onDrop(a, b),
    });
    return {
      drag,
      panHandlers: PanResponder.create(drag.pan).panHandlers,
      chipRef: (d: IsoDate) => (v: Measurable | null) => {
        chips.current[d] = v;
      },
    };
  });

  useEffect(() => () => made.drag.cancel(), [made]);

  const { pickUp, letGo, cancel, refresh } = made.drag;
  return { from, over, panHandlers: made.panHandlers, chipRef: made.chipRef, pickUp, letGo, cancel, refresh };
}
