import { useMemo, useRef } from 'react';
import { Animated, PanResponder, type GestureResponderHandlers } from 'react-native';
import { claimsSwipe, clampDrag, dismissDecision } from '@/lib/swipe-dismiss';
import { useReduceMotion } from './button';

/**
 * Makes a bottom Undo bar swipe-dismissible (sideways or down): the one hook behind every Undo bar. With Reduce Motion
 * on the bar does not follow the finger or spring back; a long enough swipe still dismisses it. Taps (Undo) pass through.
 */
export function useSwipeDismiss(onDismiss: () => void) {
  const reduceMotion = useReduceMotion();
  const pos = useRef(new Animated.ValueXY()).current;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const reduce = useRef(reduceMotion);
  reduce.current = reduceMotion;

  const handlers: GestureResponderHandlers = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => claimsSwipe(g.dx, g.dy),
        // Keeps a swipe that began near the screen edge: it dismisses, it is not "back" (components/edge-back).
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          if (!reduce.current) pos.setValue(clampDrag(g.dx, g.dy));
        },
        onPanResponderRelease: (_e, g) => {
          if (dismissDecision(g) === 'dismiss') {
            pos.setValue({ x: 0, y: 0 });
            dismiss.current();
          } else if (reduce.current) pos.setValue({ x: 0, y: 0 });
          else Animated.spring(pos, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => pos.setValue({ x: 0, y: 0 }),
      }).panHandlers,
    [pos],
  );

  return { handlers, style: { transform: pos.getTranslateTransform() } };
}
