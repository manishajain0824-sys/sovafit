import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';
import styles from './loading-shapes.module.css';
import uiStyles from './ui.module.css';

/**
 * Grey loading shapes (C7). One region per screen: screen readers hear a single "Loading" and nothing of the shapes
 * (each shape is hidden from them); the page's real title stays readable. aria-busy also tells the iPad rail's bell the page has its own header (bell.tsx).
 * The shapes sit in the real page's own frame, so nothing moves when the page lands.
 */
export function LoadingShapes({ children, className, style }: { children: ReactNode; className?: string | undefined; style?: CSSProperties | undefined }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-loading-shapes="" className={cx(styles.region, className)} style={style}>
      <span className={styles.srOnly}>Loading</span>
      {children}
    </div>
  );
}

type ShapeKind = 'bar' | 'block' | 'pill' | 'round' | 'square';

/** One grey shape. Sizes in px (a string such as "100%" is allowed for the width). */
export function Shape({ kind = 'bar', w, h, className, style, first }: { kind?: ShapeKind; w?: number | string; h: number; className?: string | undefined; style?: CSSProperties | undefined; first?: boolean | undefined }) {
  return <i aria-hidden="true" className={cx(styles.shape, styles[kind], className)} style={{ width: w, height: h, ...style }} data-shape={first ? 'first' : ''} />;
}

/**
 * The shape of a button: as wide as the real button with these words, because it holds them unseen in the
 * button's own style. A row of these wraps where the real buttons wrap, whatever the font.
 */
export function ButtonShape({ label, size = 'compact' }: { label: string; size?: 'compact' | 'regular' }) {
  return (
    <i aria-hidden="true" className={cx(styles.shape, styles.pill, styles.button)} data-shape="">
      <span className={cx(uiStyles.button, uiStyles.secondary, size === 'compact' && uiStyles.compact, styles.unseen)}>{label}</span>
    </i>
  );
}

/** Grey bars where a text goes: the text itself, unseen, takes its own room, so it wraps where the real one wraps. */
export function TextShape({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={styles.text}>
      <span className={styles.unseen}>{text}</span>
      <span className={styles.textBars}>{children}</span>
    </span>
  );
}

/** A white card holding rows (or anything else). */
export function ShapeCard({ children, className, style, first, second, inset, cardMarker }: { children: ReactNode; className?: string | undefined; style?: CSSProperties | undefined; first?: boolean | undefined; second?: boolean | undefined; inset?: boolean | undefined; cardMarker?: boolean | undefined }) {
  return (
    <div className={cx(styles.card, inset && styles.inset, className)} style={style} data-shape-card={cardMarker ? '' : undefined} data-shape-row={first ? 'first' : second ? 'second' : undefined}>
      {children}
    </div>
  );
}

/**
 * One 72 px row: a round or square picture, two lines (a title bar 13 px high, a meta bar 10 px high) and optionally a
 * small round end mark. `lead` is the picture's size (0: a row without one); `widths` are the two bars' widths.
 */
export function ShapeRow({
  lead = 40,
  leadKind = 'round',
  widths,
  end,
  first,
  second,
  titleHeight = 13,
}: {
  lead?: number;
  leadKind?: 'round' | 'square';
  /** Percent of the text column. */
  widths: [number, number];
  end?: number | undefined;
  first?: boolean | undefined;
  second?: boolean | undefined;
  titleHeight?: number;
}) {
  return (
    <div className={styles.row} data-shape-row={first ? 'first' : second ? 'second' : ''}>
      {lead ? <Shape kind={leadKind} w={lead} h={lead} first={first} /> : null}
      <div className={styles.lines}>
        <Shape w={`${widths[0]}%`} h={titleHeight} />
        <Shape w={`${widths[1]}%`} h={10} />
      </div>
      {end ? <Shape kind="round" w={end} h={end} className={styles.rowEnd} /> : null}
    </div>
  );
}

type Sizes = [phone: number, ipad: number, desktop: number];
const px = (n: number) => `${n}px`;

/** Moves what it holds down by a few pixels per screen size: [phone, iPad, desktop]. */
export function Lift({ by, children }: { by: Sizes; children: ReactNode }) {
  return (
    <div className={styles.lift} style={{ '--lift-phone': px(by[0]), '--lift-ipad': px(by[1]), '--lift-desk': px(by[2]) } as CSSProperties}>
      {children}
    </div>
  );
}

/** The empty strip at the top of a wide list card where the real page has its column names: [phone, iPad, desktop]. */
export function HeadStrip({ h }: { h: Sizes }) {
  return <div className={styles.head} style={{ '--head-phone': px(h[0]), '--head-ipad': px(h[1]), '--head-desk': px(h[2]) } as CSSProperties} />;
}

/** Row heights per screen size: [phone, iPad, desktop]. */
export function rowHeights(h: Sizes): CSSProperties {
  return { '--row-h-phone': px(h[0]), '--row-h-ipad': px(h[1]), '--row-h-desk': px(h[2]) } as CSSProperties;
}

export { styles as shapeStyles };
