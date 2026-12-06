// Logger v2: what a step layer tells its superset strip so the strip can play the gallery morph
// (lib/logger-v2-strip-morph.ts). logger-v2-pages.tsx provides one per layer; only ExerciseStrip reads it, so the
// step body's memo holds while a move starts or ends.
import { createContext } from 'react';
import type { Animated } from 'react-native';

export type StripMotion = {
  /** The layer's offset in body widths (0 shown, -1 one step left, +1 one step right), native driven. */
  u: Animated.AnimatedMultiplication;
  /** The body's width (points): the strip counter-moves by u · width to stay on screen. */
  width: number;
  /** stopKey of the layers drawn just left / right of this one (null: none), so the morph only plays towards them. */
  leftKey: string | null;
  rightKey: string | null;
};

/** null: no motion (Reduce Motion, a screen reader, or no layers): the strip sits still, as before. */
export const StripMotionContext = createContext<StripMotion | null>(null);
