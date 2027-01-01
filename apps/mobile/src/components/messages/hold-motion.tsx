import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Animated, useWindowDimensions, type HostInstance } from 'react-native';
import { useReduceMotion } from '@/components/ui/button';
import { isLargeText } from '@/lib/chat-format';
import { holdShift, olderCell } from '@/lib/hold-motion-logic';

// Press and hold in motion, like other chat apps: the bubble moves from its own place, the dimming fades in, and the
// reactions and actions grow out of the bubble; the same backwards on close. All of it follows one value, on the
// native side. With Reduce Motion things only fade. React Native's own Animated: nothing new in the build.

/** 0: the chat as usual, 1: the menu open. One for the app: only one message can be held at a time. */
export const holdProgress = new Animated.Value(0);

/** One list cell. `shift`: how far below its place it starts while the held row has grown under it. */
export type Cell = { index: number; key: string; shift: Animated.Value };

/** What a list knows about its cells, for the motion. */
export type ListMotion = { cells: Set<Cell>; heights: Map<string, number>; heldKey: string | null; closing: boolean };

export const createListMotion = (): ListMotion => ({ cells: new Set(), heights: new Map(), heldKey: null, closing: false });

export const HoldMotion = createContext<ListMotion>(createListMotion());

/** A cell's own movement: only older messages than the held one have any. */
export function useCellMotion(index: number, key: string) {
  const list = useContext(HoldMotion);
  const [cell] = useState<Cell>(() => ({ index, key, shift: new Animated.Value(0) }));
  const [translateY] = useState(() => Animated.multiply(cell.shift, Animated.subtract(1, holdProgress)));
  cell.index = index;
  cell.key = key;
  useLayoutEffect(() => {
    list.cells.add(cell);
    return () => {
      list.cells.delete(cell);
    };
  }, [list, cell]);
  return { style: { transform: [{ translateY }] }, onHeight: (height: number) => list.heights.set(key, height) };
}

const BUBBLE_INSET = 38; // The initials and their gap (bubble.tsx).

/** The held row's parts. `first`: it opened its run; `initials`: it sat beside initials (others' messages in a group). */
export function useHeldMotion({ mine, first, initials }: { mine: boolean; first: boolean; initials: boolean }) {
  const list = useContext(HoldMotion);
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const rootRef = useRef<HostInstance>(null);
  const bubbleRef = useRef<HostInstance>(null);
  const [from] = useState(() => ({ x: new Animated.Value(0), y: new Animated.Value(0) }));
  const [move] = useState(() => {
    const rest = Animated.subtract(1, holdProgress);
    return { x: Animated.multiply(from.x, rest), y: Animated.multiply(from.y, rest) };
  });

  // Before the grown row is painted (measuring answers at once), so the first frame is the old place.
  useLayoutEffect(() => {
    const key = list.heldKey;
    rootRef.current?.measureInWindow((_x, top, _w, height) => {
      bubbleRef.current?.measureInWindow((_bx, bubbleTop) => {
        const shift = holdShift({
          oldHeight: key === null ? undefined : list.heights.get(key),
          newHeight: height,
          bubbleTop: bubbleTop - top,
          topGap: first ? 13 : 6,
          inset: initials && !isLargeText(fontScale) ? BUBBLE_INSET : 0,
          reduceMotion,
        });
        from.x.setValue(shift.dx);
        from.y.setValue(shift.dy);
        const heldIndex = [...list.cells].find((c) => c.key === key)?.index;
        if (heldIndex !== undefined) list.cells.forEach((c) => c.shift.setValue(olderCell(c.index, heldIndex) ? shift.older : 0));
      });
    });
    return () => list.cells.forEach((c) => c.shift.setValue(0));
    // Measured once, as the row opens.
  }, []);

  const scale = reduceMotion ? 1 : holdProgress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  const side = mine ? 'right' : 'left';
  return {
    rootRef,
    bubbleRef,
    closing: list.closing,
    bubble: { transform: [{ translateX: move.x }, { translateY: move.y }] },
    tray: { opacity: holdProgress, transformOrigin: `${side} bottom`, transform: [{ translateY: move.y }, { scale }] },
    menu: { opacity: holdProgress, transformOrigin: `${side} top`, transform: [{ translateY: move.y }, { scale }] },
  };
}
