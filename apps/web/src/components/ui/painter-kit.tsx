import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

/** The painter kit (P3, rules 21-27; classes in app/globals.css). Names mirror the phone kit (apps/mobile painter kit). */
export type PainterCardVariant = 'l1' | 'hero' | 'row' | 'tile' | 'nested';

/** One card form: l1 (standard), hero (one per screen: accent border + glow), row (list row, curved left line), tile (small, curved bottom line), nested (inside a card). `accent` adds the left line to an l1. */
export function PainterCard({ variant = 'l1', accent = false, className, ...rest }: HTMLAttributes<HTMLDivElement> & { variant?: PainterCardVariant; accent?: boolean }) {
  return <div {...rest} data-accent={variant === 'l1' && accent ? '' : undefined} className={cx(`card-${variant}`, className)} />;
}

/** Section label (rule 26): small caps text2, no rule line. Renders a heading element (`as`, default h2). */
export function SectionLabel({ as: Tag = 'h2', className, ...rest }: HTMLAttributes<HTMLHeadingElement> & { as?: 'h2' | 'h3' | 'p' }) {
  return <Tag {...rest} className={cx('lbl', className)} />;
}

/**
 * Action pill (rule 21): colour emphasis, 34 px visual / 44 px hit. `tap` makes the button box itself 44 on phones and
 * touch tablets (what the UI audit measures), with the pill drawn at its own size inside.
 */
export function PillAction({ type = 'button', tap = false, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tap?: boolean }) {
  return (
    <button type={type} {...rest} className={cx(tap ? 'tap-box' : 'pill-action', className)}>
      {tap ? <span className="pill-action">{children}</span> : children}
    </button>
  );
}

/** A capsule label; with `onClick` it is a toggle button (`selected` = aria-pressed). `tap` as on PillAction. */
export function FilterChip({ selected = false, onClick, tap = false, className, children, ...rest }: Omit<HTMLAttributes<HTMLElement>, 'onClick'> & { selected?: boolean; onClick?: () => void; tap?: boolean }) {
  if (!onClick) return <span {...rest} className={cx('chip', className)}>{children}</span>;
  return (
    <button type="button" {...rest} aria-pressed={selected} onClick={onClick} className={cx(tap ? 'tap-box' : 'chip', className)}>
      {tap ? <span className="chip">{children}</span> : children}
    </button>
  );
}

/** Segmented control: equal options on a track, the selected one filled with primary. */
export function Segment<T extends string>({ options, value, onChange, 'aria-label': ariaLabel, className }: { options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (v: T) => void; 'aria-label'?: string; className?: string }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cx('seg', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The tile that holds an icon (give the glyph `currentColor`). Decorative: hidden from screen readers. */
export function IconTile({ children, className }: { children: ReactNode; className?: string }) {
  return <span aria-hidden="true" className={cx('icon-tile', className)}>{children}</span>;
}

/** A round 36 px icon button with a 44 px hit area. The label is required: an icon alone says nothing to a screen reader. */
export function IconButton({ 'aria-label': ariaLabel, type = 'button', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { 'aria-label': string }) {
  return <button type={type} {...rest} aria-label={ariaLabel} className={cx('icon-button', className)} />;
}

/** Mountain art behind a coach page (rule 23, desktop only). Put it first inside an element with class `mt-host`. Decorative: aria-hidden. */
export function MountainHeader() {
  return (
    <div aria-hidden="true" className="mt-art">
      <div className="mt-band" />
      <div className="mt-band2" />
    </div>
  );
}

/** A whole coach page on the mountain art (rule 23): the host fills the content area edge to edge; the art is hidden on a phone. */
export function MountainPage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('mt-host', 'mt-page', className)}>
      <MountainHeader />
      {children}
    </div>
  );
}
