import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';
import styles from './loading-shapes.module.css';

/**
 * Grey loading shapes (C7). One region per screen: screen readers hear a single "Loading" and nothing of the shapes
 * (each shape is hidden from them); the page's real title stays readable. aria-busy also tells the iPad rail's bell the page has its own header (bell.tsx).
 * The shapes sit in the real page's own frame, so nothing moves when the page lands.
 */
export function LoadingShapes({ children, className, style }: { children: ReactNode; className?: string | undefined; style?: CSSProperties | undefined }) {
  return (
    <div role="status" aria-busy="true" data-loading-shapes="" className={cx(styles.region, className)} style={style}>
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

/** A white card holding rows (or anything else). */
export function ShapeCard({ children, className, style, first }: { children: ReactNode; className?: string | undefined; style?: CSSProperties | undefined; first?: boolean | undefined }) {
  return (
    <div className={cx(styles.card, className)} style={style} data-shape-row={first ? 'first' : undefined}>
      {children}
    </div>
  );
}

/**
 * One 72 px row: a round or square picture, two lines (a title bar 13 px high, a meta bar 10 px high) and optionally a
 * small round end mark. `lead` is the picture's size; `widths` are the two bars' widths.
 */
export function ShapeRow({
  lead = 40,
  leadKind = 'round',
  widths,
  end,
  first,
  titleHeight = 13,
}: {
  lead?: number;
  leadKind?: 'round' | 'square';
  /** Percent of the text column. */
  widths: [number, number];
  end?: number | undefined;
  first?: boolean | undefined;
  titleHeight?: number;
}) {
  return (
    <div className={styles.row} data-shape-row={first ? 'first' : ''}>
      <Shape kind={leadKind} w={lead} h={lead} first={first} />
      <div className={styles.lines}>
        <Shape w={`${widths[0]}%`} h={titleHeight} />
        <Shape w={`${widths[1]}%`} h={10} />
      </div>
      {end ? <Shape kind="round" w={end} h={end} className={styles.rowEnd} /> : null}
    </div>
  );
}

export { styles as shapeStyles };
