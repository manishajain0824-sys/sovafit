import { useId, type CSSProperties } from 'react';
import { LOGO_LOCKUP, LOGO_MARK, logoMarkSvg, logoUid, logoWordSvg } from '@caltracker/design-tokens';
import { cx } from './cx';
import styles from './ui.module.css';

type LogoProps = {
  /** `md` (header, ~36 px tall) or `lg` (sign-in, ~65 px). Both draw the full owl with its O-V-A face, as on the
   *  iPhone app icon (PO 2026-11-29: the same logo everywhere; it stays readable down to 20 px). */
  size?: 'md' | 'lg';
  /** `mark` shows only the owl, for tight spaces such as the collapsed sidebar. */
  variant?: 'full' | 'mark';
  /** `mono` draws the owl in the text colour too (single-colour logo, e.g. on a copper band). `metal` draws it in the
   *  app icon's brushed-copper gradient (signed-out pages on espresso). */
  tone?: 'brand' | 'mono' | 'metal';
  className?: string | undefined;
};

/** The owl's colour: the theme's logo copper, or the text colour when single-colour. Every part of the drawing is
 *  `currentColor`, so the colour is set with CSS `color` (the wordmark inherits the text colour). */
const markColor = (tone: LogoProps['tone']): CSSProperties => (tone === 'mono' ? {} : { color: 'var(--ct-logo-mark)' });

/** The app icon's metallic copper, light to deep, across the owl (in the 1254 logo canvas). The icon's own colours. */
const metalGradient = (id: string) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="279.5" y1="173" x2="974" y2="1025">` +
  '<stop offset="0" stop-color="#F2B98B"/><stop offset=".3" stop-color="#BC744B"/><stop offset=".5" stop-color="#DB9767"/>' +
  '<stop offset=".76" stop-color="#94502C"/><stop offset="1" stop-color="#6A3115"/></linearGradient>';

/** The Sova owl alone: the full S-O-V-A mark of the app icon (the collapsed sidebar draws it ~28 px tall). Same
 *  drawing as packages/design-tokens/assets/logo-mark-mono.svg. */
export function LogoMark({ className, tone = 'brand' }: { className?: string | undefined; tone?: LogoProps['tone'] }) {
  const uid = logoUid(useId());
  return (
    <svg
      viewBox={LOGO_MARK.viewBox}
      aria-hidden="true"
      focusable="false"
      data-logo="mark"
      className={cx(styles.logoMark, className)}
      style={markColor(tone)}
      dangerouslySetInnerHTML={{ __html: logoMarkSvg({ fill: 'currentColor', uid }) }}
    />
  );
}

export function Logo({ size = 'md', variant = 'full', tone = 'brand', className }: LogoProps) {
  const uid = logoUid(useId());
  if (variant === 'mark') {
    return (
      <span role="img" aria-label="Sovafit" className={cx(styles.logo, styles[`logo-${size}`], className)}>
        <LogoMark tone={tone} />
      </span>
    );
  }
  // Every web size is 20 px tall or more, so the lockup always uses the full owl (LOGO_SMALL_BELOW).
  const lockup = LOGO_LOCKUP.full;
  const owl = tone === 'metal'
    ? logoMarkSvg({ fill: `url(#${uid}-metal)`, uid, extraDefs: metalGradient(`${uid}-metal`) })
    : logoMarkSvg({ fill: 'currentColor', uid });
  const color = tone === 'brand' ? ' style="color: var(--ct-logo-mark)"' : '';
  const html = `<g transform="${lockup.mark}"${color}>${owl}</g><g transform="${lockup.word}">${logoWordSvg('currentColor')}</g>`;
  return (
    <span role="img" aria-label="Sovafit" className={cx(styles.logo, styles[`logo-${size}`], className)}>
      <svg
        viewBox={lockup.viewBox}
        aria-hidden="true"
        focusable="false"
        data-logo="lockup"
        data-ph-safe=""
        className={styles.logoLockup}
        style={{ aspectRatio: `${lockup.width} / ${lockup.height}` }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </span>
  );
}
