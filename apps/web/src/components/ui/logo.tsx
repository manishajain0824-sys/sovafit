import {
  LOGO_LOCKUP,
  LOGO_MARK_PATH,
  LOGO_MARK_VIEWBOX,
  LOGO_WORD_PARTS,
  LOGO_WORD_STROKE,
} from '@caltracker/design-tokens';
import { cx } from './cx';
import styles from './ui.module.css';

type LogoProps = {
  size?: 'md' | 'lg';
  /** `mark` shows only the Step Up mark, for tight spaces such as the collapsed sidebar. */
  variant?: 'full' | 'mark';
  /** `mono` draws the mark in the text colour too (single-colour logo, e.g. on a copper band). */
  tone?: 'brand' | 'mono';
  className?: string | undefined;
};

/** The Step Up mark's colour: the theme's logo copper (ivory in dark), or the text colour when single-colour. */
const markFill = (tone: LogoProps['tone']) => (tone === 'mono' ? 'currentColor' : 'var(--ct-logo-mark)');

/** The drawn "sovafit" wordmark, in the current text colour (no font needed). */
function Wordmark() {
  return (
    <g transform={`translate(${LOGO_LOCKUP.word.x} ${LOGO_LOCKUP.word.y})`}>
      {LOGO_WORD_PARTS.map((p, i) => {
        const paint =
          p.paint === 'stroke'
            ? { fill: 'none', stroke: 'currentColor', strokeWidth: LOGO_WORD_STROKE, strokeLinecap: 'butt' as const, strokeLinejoin: 'miter' as const }
            : { fill: 'currentColor' };
        return p.kind === 'path' ? <path key={i} d={p.d} {...paint} /> : <circle key={i} cx={p.cx} cy={p.cy} r={p.r} {...paint} />;
      })}
    </g>
  );
}

/** The Sovafit mark ("Step Up": a forward-leaning peak with one stair cut into its rising edge).
 *  Same drawing as packages/design-tokens/assets/logo-mark.svg, coloured through tokens. */
export function LogoMark({ className, tone = 'brand' }: { className?: string | undefined; tone?: LogoProps['tone'] }) {
  return (
    <svg viewBox={LOGO_MARK_VIEWBOX} aria-hidden="true" focusable="false" data-logo="mark" className={cx(styles.logoMark, className)}>
      <path d={LOGO_MARK_PATH} style={{ fill: markFill(tone) }} />
    </svg>
  );
}

export function Logo({ size = 'md', variant = 'full', tone = 'brand', className }: LogoProps) {
  const { mark } = LOGO_LOCKUP;
  return (
    <span role="img" aria-label="Sovafit" className={cx(styles.logo, styles[`logo-${size}`], className)}>
      {variant === 'full' ? (
        <svg viewBox={LOGO_LOCKUP.viewBox} aria-hidden="true" focusable="false" data-logo="lockup" data-ph-safe="" className={styles.logoLockup}>
          <path d={LOGO_MARK_PATH} transform={`translate(${mark.x} ${mark.y}) scale(${mark.scale})`} style={{ fill: markFill(tone) }} />
          <Wordmark />
        </svg>
      ) : (
        <LogoMark tone={tone} />
      )}
    </span>
  );
}
