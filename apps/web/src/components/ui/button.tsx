'use client';

import Link from 'next/link';
import { useId, type ButtonHTMLAttributes, type ComponentProps, type MouseEvent } from 'react';
import { cx } from './cx';
import styles from './ui.module.css';

/**
 * The button set (docs/design/ui-rules.md §4):
 * - `primary` (Main): copper pill, the one main action of a view (Invite client, Watch live, Send, Finish).
 * - `create`: the same copper button, for making a new thing when that is the view's main action ("+ New workout").
 * - `secondary`: a `line` outline, text colour (Cancel, alternatives, other "+" adds).
 * - `quiet`: tonal `fill`, no border: the one action repeated on every list row (Log session, Assign, Resend).
 * - `danger`: red, only the confirm button of a destructive confirm ("Delete workout").
 * - `finish`: the same copper button, Finish in live sessions.
 * - `big`: the page's one big main button (Invite client, Start assessment, Log session, + Exercise, + Log metric). The
 *   same as `primary`, except in the light refresh (lib/light-refresh.ts): bright orange with a 19 px bold label.
 */
export type ButtonVariant = 'primary' | 'create' | 'secondary' | 'quiet' | 'danger' | 'finish' | 'big';
/** `regular` is 48 px tall; `compact` 44 px, for dense toolbars and list rows. */
export type ButtonSize = 'regular' | 'compact';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** While true the button can't be used and is announced as busy. */
  pending?: boolean;
  /**
   * Why the button can't be used yet ("Pick at least 1 client"): read out with the button (aria-describedby). A
   * disabled button stays focusable (aria-disabled) so this can be found.
   */
  disabledReason?: string | undefined;
  /** Its text, its labels (aria-label, title) and everything inside it are fixed product copy (never a name, number or anything typed): shown in session recordings. */
  phSafe?: boolean;
  /**
   * Also sets the native `disabled` attribute. Only for a submit button that must do nothing before the page's script
   * has loaded: until then the click handler that stops a disabled button is not attached, and a plain browser submit
   * would skip the form's own handler. Native disabled also stops Enter in a field from sending the form. Shown with
   * only the fill dimmed (the label stays full strength): it lasts a moment on every load.
   */
  nativeDisabled?: boolean;
};

/**
 * A kit button. `disabled` (and `pending`) keep it focusable: it gets aria-disabled, shows at half strength and does
 * nothing when pressed, instead of the native disabled attribute that hides it from the keyboard.
 */
export function Button({
  variant = 'primary',
  size = 'regular',
  pending = false,
  phSafe = false,
  disabled,
  nativeDisabled = false,
  disabledReason,
  className,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const inert = Boolean(disabled) || pending;
  const reason = inert && disabledReason && !pending ? disabledReason : null;
  const describedBy = cx(rest['aria-describedby'], reason ? reasonId : null) || undefined;
  return (
    <>
      <button
        {...rest}
        data-ph-safe={phSafe ? '' : undefined}
        type={type}
        disabled={nativeDisabled || undefined}
        data-preload={nativeDisabled ? '' : undefined}
        aria-disabled={inert || undefined}
        aria-busy={pending || undefined}
        aria-describedby={describedBy}
        onClick={(e: MouseEvent<HTMLButtonElement>) => {
          // Also stops a disabled submit button from sending its form (a click, or Enter in a field).
          if (inert) {
            e.preventDefault();
            return;
          }
          onClick?.(e);
        }}
        className={cx(styles.button, styles[variant], size === 'compact' && styles.compact, className)}
      />
      {reason ? (
        <span id={reasonId} hidden>
          {reason}
        </span>
      ) : null}
    </>
  );
}

/** The kit button's classes, for a control that must look like a Button but isn't one (the Assign menu's trigger). */
export function buttonClassName(variant: ButtonVariant = 'primary', size: ButtonSize = 'regular'): string {
  return cx(styles.button, styles[variant], size === 'compact' && styles.compact);
}

export type ButtonLinkProps = ComponentProps<typeof Link> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Its text, its labels (aria-label, title) and everything inside it are fixed product copy (never a name, number or anything typed): shown in session recordings. */
  phSafe?: boolean;
};

/** A link that looks like a Button (use for navigation and external links). Callers add rel/target for external URLs. */
export function ButtonLink({ variant = 'primary', size = 'regular', phSafe = false, className, ...rest }: ButtonLinkProps) {
  return (
    <Link
      {...rest}
      data-ph-safe={phSafe ? '' : undefined}
      className={cx(styles.button, styles[variant], size === 'compact' && styles.compact, className)}
    />
  );
}
