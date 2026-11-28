import { cx } from './cx';
import styles from './ui.module.css';

type LogoProps = {
  size?: 'md' | 'lg';
  /** `mark` shows only the S mark, for tight spaces such as the collapsed sidebar. */
  variant?: 'full' | 'mark';
  className?: string | undefined;
};

/** The Sovafit mark: an "S" drawn from two stacked arcs, finishing with a dot (same style as the old CalTracker C).
 *  Same drawing as packages/design-tokens/assets/logo-mark.svg, coloured through tokens. */
export function LogoMark({ className }: { className?: string | undefined }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={cx(styles.logoMark, className)}>
      <rect width="120" height="120" rx="27" style={{ fill: 'var(--ct-brand)' }} />
      <path
        d="M81.8 35.8 A24 17 0 1 0 60 60 A24 17 0 1 1 53.8 93.4"
        fill="none"
        strokeWidth="16"
        strokeLinecap="round"
        style={{ stroke: 'var(--ct-on-brand)' }}
      />
      <circle cx="38" cy="76" r="9" style={{ fill: 'var(--ct-brand-dot)' }} />
    </svg>
  );
}

export function Logo({ size = 'md', variant = 'full', className }: LogoProps) {
  return (
    <span role="img" aria-label="Sovafit" className={cx(styles.logo, styles[`logo-${size}`], className)}>
      <LogoMark />
      {variant === 'full' ? (
        <span aria-hidden="true" data-ph-safe="">
          sovafit
        </span>
      ) : null}
    </span>
  );
}
