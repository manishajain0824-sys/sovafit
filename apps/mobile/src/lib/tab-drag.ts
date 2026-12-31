/**
 * Pure rules for dragging across the tab bar (components/glass-tab-bar.tsx; drawing of 31 Dec, approved "exactly as
 * drawn": ~/sovafit-ops/feedback/2026-12-31-glass-tab-bar). A bubble follows the finger along the bar; the screen
 * changes only when the finger lifts on a tab, and lifting off the bar cancels. Sizes are the drawing's, in points for
 * its 78 pt tabs, and scale with the real tab width. Units: points (React Native gesture coordinates).
 */

/** Where the tab buttons sit along the bar: the first one's left edge, each one's width, how many. */
export interface TabStrip {
  left: number;
  itemWidth: number;
  count: number;
}

/** iOS 26 glass lens; a soft highlight (Android, older iPhones); a solid outlined pill (iOS 26, Reduce Transparency). */
export type BubbleKind = 'glass' | 'soft' | 'solid';

export interface BubblePose {
  centreX: number;
  width: number;
  height: number;
  /** The tab drawn in the accent colour while dragging; null lights none (the glass lens inks what is under it). */
  litIndex: number | null;
}

/** The drawing's tab width: every size below is for it. */
const DRAWN_TAB = 78;
/** A sideways move past this takes the touch from the tab button (a tap never moves this far). */
const CLAIM_SLOP = 10;
/** The soft highlight lights its tab while it is this close to the tab's centre (in tabs). */
const SOFT_LIT_WITHIN = 0.2;

/** The bubble as the finger goes down and as it lifts: it grows out of, and shrinks back to, this. */
export const BUBBLE_PRESS = { width: 84, height: 52 } as const;

/** Whether the bar takes over a touch: a mostly sideways drag, not a tap or a scroll. */
export function claimsTabDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) > CLAIM_SLOP && Math.abs(dx) > Math.abs(dy);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The tab under x. */
export function tabIndexAt(x: number, s: TabStrip): number {
  return clamp(Math.floor((x - s.left) / s.itemWidth), 0, s.count - 1);
}

export function tabCentre(index: number, s: TabStrip): number {
  return s.left + s.itemWidth * (index + 0.5);
}

export function bubbleKind({ liquidGlass, reduceTransparency }: { liquidGlass: boolean; reduceTransparency: boolean }): BubbleKind {
  if (!liquidGlass) return 'soft';
  return reduceTransparency ? 'solid' : 'glass';
}

/**
 * Where the bubble is and how big, for a finger at x. It follows the finger between the first and last tab centres and
 * stretches as it crosses from one tab to the next; with Reduce Motion it steps to the tab under the finger and keeps
 * one size.
 */
export function bubblePose(x: number, s: TabStrip, kind: BubbleKind, reduceMotion: boolean): BubblePose {
  const k = s.itemWidth / DRAWN_TAB;
  const under = tabIndexAt(x, s);
  // Position in tabs, centre to centre (0 = over the first tab), and how far it is from the nearest one (0 to 0.5).
  const pos = clamp((x - s.left) / s.itemWidth - 0.5, 0, s.count - 1);
  const off = Math.abs(pos - Math.round(pos));
  const stretch = reduceMotion ? 0 : off * 2;
  const centreX = reduceMotion ? tabCentre(under, s) : s.left + s.itemWidth * (pos + 0.5);
  switch (kind) {
    case 'glass':
      return reduceMotion
        ? { centreX, width: 88 * k, height: 52, litIndex: null }
        : { centreX, width: (96 + 32 * stretch) * k, height: 62 - 6 * stretch, litIndex: null };
    case 'soft':
      return {
        centreX,
        width: (72 + 12 * stretch) * k,
        height: 48,
        litIndex: reduceMotion ? under : off < SOFT_LIT_WITHIN ? Math.round(pos) : null,
      };
    case 'solid':
      return { centreX, width: 92 * k, height: 52, litIndex: under };
  }
}

/**
 * The tab to open when the finger lifts at (x, y): the one under it, if it is on the bar (y below the bar's top) and
 * not the tab already open. Null does nothing.
 */
export function releaseTab(x: number, y: number, s: TabStrip, barTop: number, currentIndex: number): number | null {
  if (y < barTop) return null;
  const index = tabIndexAt(x, s);
  return index === currentIndex ? null : index;
}

/** The glass lens's fill: the bar colour with 7 % of the accent mark (#RRGGBB in, #RRGGBB out). */
export function lensFill(bar: string, mark: string): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mix = [0, 1, 2].map((i) => Math.round(ch(bar, i) * 0.93 + ch(mark, i) * 0.07));
  return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
