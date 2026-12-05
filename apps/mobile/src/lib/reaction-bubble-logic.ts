// The LinkedIn-style reaction bubble on community posts (RB1–RB3, PO-approved for build 13). Pure, so the geometry
// (where the bubble sits, which emoji is under the finger) and the chip's text are unit tested. The reaction rules
// themselves (several per person, a tap toggles one) stay in @caltracker/shared.
import { REACTIONS, summarizeReactions, type ReactionKey, type ReactionRow } from '@caltracker/shared';

/** A quick tap on the feed chip toggles this one for the viewer. */
export const QUICK_REACTION: ReactionKey = 'muscle';

/** Press and hold this long (ms) to open the bubble. */
export const HOLD_MS = 350;

/** Six 44 pt emojis: 6 + 6 × 44 + 5 × 4 + 6 = 296 pt wide, 56 pt tall. */
export const BUBBLE = {
  item: 44,
  itemGap: 4,
  padding: 6,
  width: 296,
  height: 56,
  /** Between the chip and the bubble. */
  gap: 8,
  /** Kept clear of the screen edges. */
  gutter: 16,
  /** Room needed between the chip and the status bar to open above it; otherwise it flips below. */
  roomAbove: 72,
  /** How far above or below the bubble the finger still counts as on it (the finger hides the bubble). */
  slop: 40,
} as const;

/** Past this many points the hold is cancelled (the feed scrolls instead). */
const MOVE_CANCEL = 10;

export type Rect = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };
export type Viewport = { width: number; height: number; safeTop: number; safeBottom: number };
export type BubbleLayout = { left: number; top: number; placement: 'above' | 'below'; centers: number[] };

/**
 * Where the bubble sits for a chip (window coordinates): above with left edges lined up, or below near the top. With
 * `avoid` (a comment's own box) it sits above that box, or below it when there is no room above, so it never covers the
 * comment's name or words; when neither side has room it takes the side with more.
 */
export function bubbleLayout(chip: Rect, view: Viewport, avoid?: { y: number; height: number }): BubbleLayout {
  const top0 = avoid ? avoid.y : chip.y;
  const bottom0 = avoid ? avoid.y + avoid.height : chip.y + chip.height;
  let placement: 'above' | 'below' = top0 - view.safeTop >= BUBBLE.roomAbove ? 'above' : 'below';
  if (avoid && placement === 'below') {
    const roomBelow = view.height - view.safeBottom - bottom0;
    if (roomBelow < BUBBLE.gap + BUBBLE.height && top0 - view.safeTop > roomBelow) placement = 'above';
  }
  const top = placement === 'above' ? top0 - BUBBLE.gap - BUBBLE.height : bottom0 + BUBBLE.gap;
  const maxLeft = Math.max(BUBBLE.gutter, view.width - BUBBLE.gutter - BUBBLE.width);
  const left = Math.min(maxLeft, Math.max(BUBBLE.gutter, chip.x));
  const step = BUBBLE.item + BUBBLE.itemGap;
  const centers = REACTIONS.map((_, i) => left + BUBBLE.padding + BUBBLE.item / 2 + i * step);
  return { left, top, placement, centers };
}

/** The index of the emoji under the finger, or null when the finger is away from the bubble. */
export function emojiIndexAt(p: Point, l: BubbleLayout): number | null {
  if (p.x < l.left || p.x > l.left + BUBBLE.width) return null;
  if (p.y < l.top - BUBBLE.slop || p.y > l.top + BUBBLE.height + BUBBLE.slop) return null;
  const step = BUBBLE.item + BUBBLE.itemGap;
  const i = Math.floor((p.x - l.left - BUBBLE.padding + BUBBLE.itemGap / 2) / step);
  return Math.min(REACTIONS.length - 1, Math.max(0, i));
}

/** The finger moved far enough before the hold to count as a scroll, not a press. */
export function movedTooFar(start: Point, now: Point): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) > MOVE_CANCEL;
}

export type ReleaseAction = { kind: 'pick'; index: number } | { kind: 'stay' } | { kind: 'close' };

/**
 * Letting go with the bubble open: on an emoji picks it (toggles it for the viewer); without having slid away from the
 * chip keeps the bubble open so one can be tapped; anywhere else closes it with no change.
 */
export function bubbleRelease(s: { hovered: number | null; slid: boolean }): ReleaseAction {
  if (s.hovered !== null) return { kind: 'pick', index: s.hovered };
  return s.slid ? { kind: 'close' } : { kind: 'stay' };
}

export type FeedChipSummary = { text: string; mine: boolean; accessibilityLabel: string; accessibilityHint: string };

/**
 * The feed's one reaction chip: the viewer's own reactions first, then the most used, at least two ("❤️ 3 · 🔥 2");
 * "+ React" with none. `mine` gives it the mine fill and copper ring.
 */
export function feedChipSummary(rows: readonly ReactionRow[], me: string): FeedChipSummary {
  const summary = summarizeReactions(rows, me);
  const quick = REACTIONS.find((r) => r.key === QUICK_REACTION)!;
  const haveQuick = summary.some((s) => s.key === QUICK_REACTION && s.mine);
  const accessibilityHint = haveQuick ? `Double-tap to remove your ${quick.label} reaction` : `Double-tap to react with ${quick.label}`;
  if (summary.length === 0) return { text: '+ React', mine: false, accessibilityLabel: 'No reactions yet', accessibilityHint };

  const mineOnes = summary.filter((s) => s.mine);
  const others = summary
    .filter((s) => !s.mine)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.count - a.s.count || a.i - b.i)
    .map(({ s }) => s);
  const shown = [...mineOnes, ...others.slice(0, Math.max(0, 2 - mineOnes.length))];
  const byCount = summary
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.count - a.s.count || a.i - b.i)
    .map(({ s }) => `${s.label} ${s.count}`);
  const yours = mineOnes.length > 0 ? `. Yours: ${mineOnes.map((s) => s.label).join(', ')}` : '';
  return {
    text: shown.map((s) => `${s.emoji} ${s.count}`).join(' · '),
    mine: mineOnes.length > 0,
    accessibilityLabel: `Reactions: ${byCount.join(', ')}${yours}`,
    accessibilityHint,
  };
}

/** One emoji in the bubble, for VoiceOver (each toggles the viewer's reaction). */
export function bubbleItemLabel(r: { label: string }, mine: boolean): string {
  return mine ? `Remove your ${r.label} reaction` : `React with ${r.label}`;
}
