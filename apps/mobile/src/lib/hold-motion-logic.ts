// The press and hold menu's motion (chat messages): where the held parts start from. Pure, so it is tested here;
// components/messages/hold-motion.tsx draws it.

export const HOLD_MS = 200;

type Input = {
  /** The row's height before it was held (undefined: never laid out). */
  oldHeight: number | undefined;
  newHeight: number;
  /** The held bubble's top inside the held row. */
  bubbleTop: number;
  /** The row's space above the bubble before it was held. */
  topGap: number;
  /** How far to the right the bubble was (beside the initials in a group). */
  inset: number;
  reduceMotion: boolean;
};

/**
 * The held row keeps its bottom edge and grows upward, so: `dx`, `dy` take the bubble back to its old place, and
 * `older` takes the messages above it back to theirs.
 */
export function holdShift({ oldHeight, newHeight, bubbleTop, topGap, inset, reduceMotion }: Input) {
  if (reduceMotion || oldHeight === undefined) return { dx: 0, dy: 0, older: 0 };
  return { dx: inset, dy: newHeight - bubbleTop - (oldHeight - topGap), older: newHeight - oldHeight };
}

/** The chat list is upside down: index 0 is the newest, so older messages have larger indexes. */
export const olderCell = (index: number, heldIndex: number) => index > heldIndex;
