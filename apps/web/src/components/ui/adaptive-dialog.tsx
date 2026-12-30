'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { FOCUSABLE, PICKER, isTouchScreen, tabWrapTarget } from '@/components/calendar/show-dialog';
import { useHistoryLayer } from '@/lib/use-history-layer';
import { Button } from './button';
import { useSheetPull } from './sheet-pull';
import { cx } from './cx';
import styles from './adaptive-dialog.module.css';

/** A bottom sheet below this (phone, phone sideways, iPad Split View); a centred dialog otherwise. Matches the CSS. */
export const SHEET_MEDIA = '(max-width: 599.98px), (max-height: 499.98px)';
const isSheetNow = () => window.matchMedia(SHEET_MEDIA).matches;

export type AdaptiveDialogHandle = {
  /** Closes straight away (after a save, say), without the "Discard changes?" question. Resolves once closed. */
  close: () => Promise<void>;
  /** Closes the way × does: asks "Discard changes?" first while `dirty`, and does nothing while `busy`. */
  requestClose: () => void;
};

export type AdaptiveDialogProps = {
  /** Names this pop-up in the address while it is open (`?sheet=<historyId>`), so Back closes it. Unique per item. */
  historyId: string;
  title: ReactNode;
  /** The title is fixed product copy (no names): shown in session recordings. */
  titleSafe?: boolean;
  subtitle?: ReactNode;
  /** The subtitle sits above the title (a small eyebrow), as drawn for Edit calories. */
  subtitleFirst?: boolean;
  children?: ReactNode;
  /** The action buttons, pinned under the scrolling body. Main action last. */
  footer?: ReactNode;
  /** Called once the dialog has closed, whichever way (×, Esc, backdrop, pull down, Back, close()). */
  onClose: () => void;
  /** Unsaved changes: ×, Esc, backdrop, pull down and Back ask "Discard changes?" first. */
  dirty?: boolean;
  /** Extra words after "Discard changes?" (what would be lost). */
  discardText?: string;
  /** Replaces the "Discard changes?" words when losing the changes needs its own question (recovery codes). */
  discardTitle?: string;
  /** The two answers to the discard question; "Keep editing" and "Discard" unless a screen needs its own words. */
  discardKeepLabel?: string;
  discardCloseLabel?: string;
  /** Saving: nothing closes it until done. */
  busy?: boolean;
  /** Centred width on iPad and desktop: medium 560, wide 800. */
  size?: 'medium' | 'wide';
  role?: 'dialog' | 'alertdialog';
  /** The id of the text that describes the dialog (a confirm's question). */
  describedBy?: string;
  /** On touch screens start on the dialog itself, so no keyboard or picker pops open (pickers, long lists). */
  noKeyboardOnTouch?: boolean;
  /** Phone: the footer buttons stack full width, the last (main) one on top (destructive confirms). */
  stackFooterOnPhone?: boolean;
  /** Phone (narrow): fill the whole screen instead of growing to fit (long forms: Assign, pickers, scan entry). */
  fullScreenOnPhone?: boolean;
  /** Phone (with fullScreenOnPhone): a back arrow before the title instead of the × (a page inside a form). */
  backOnPhone?: boolean;
  /** iPad and desktop: a solid drawer from the right edge, full height, instead of a centred box. */
  side?: boolean;
  /** "Discard changes?" shows as a centred box over the faded dialog instead of a strip above the footer (drawn for Edit calories). */
  discardBox?: boolean;
  /** A plain two-button question (not about unsaved changes) shown in the Discard question's centred box over a bare dialog: Esc, outside tap, Back and Cancel all cancel. */
  confirmBox?: { title: string; text: string; cancelLabel: string; goLabel: string; goTestId?: string; onGo: () => void };
  className?: string;
  ref?: Ref<AdaptiveDialogHandle>;
};

/**
 * The one pop-up (docs/design/ui-rules.md §5). A bottom sheet when the window is narrow (< 600) or short (< 500, a
 * phone on its side or an iPad with the keyboard up), else a dialog centred in the window. The title bar and the
 * buttons stay put; only the middle scrolls, and the buttons stay above the on-screen keyboard. It is one step of
 * browser history, so Back and iOS swipe-back close it. Never open another dialog from inside one.
 *
 * Mount it to open it; it calls onClose when it has closed. Focus moves in on open and returns to whatever opened it.
 */
export function AdaptiveDialog({
  historyId,
  title,
  titleSafe = false,
  subtitle,
  subtitleFirst = false,
  children,
  footer,
  onClose,
  dirty = false,
  discardText,
  discardTitle,
  discardKeepLabel = 'Keep editing',
  discardCloseLabel = 'Discard',
  busy = false,
  size = 'medium',
  role = 'dialog',
  describedBy,
  noKeyboardOnTouch = false,
  stackFooterOnPhone = false,
  fullScreenOnPhone = false,
  side = false,
  backOnPhone = false,
  discardBox = false,
  confirmBox,
  className,
  ref,
}: AdaptiveDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const discardRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const discardId = useId();
  const [asking, setAsking] = useState(false);
  const closed = useRef(false);
  const state = useRef({ dirty, busy, onClose });
  // Before the page is drawn: Esc or × in the moment "Saving…" shows must already find the pop-up busy.
  useLayoutEffect(() => {
    state.current = { dirty, busy, onClose };
  }, [dirty, busy, onClose]);

  const finish = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    state.current.onClose();
  }, []);

  // True from the moment × (Esc, pull) asked until the coach touches anything else in the pop-up.
  const quiet = useRef(false);
  const { release } = useHistoryLayer({
    id: historyId,
    onBack: () => {
      if (closed.current) return;
      const { dirty: isDirty, busy: isBusy } = state.current;
      if (isBusy) return false;
      if (isDirty) {
        quiet.current = true;
        setAsking(true);
        return false;
      }
      closed.current = true;
      finish();
    },
  });

  const close = useCallback(async () => {
    if (closed.current) return;
    closed.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    await release();
    state.current.onClose();
  }, [release]);

  const requestClose = useCallback(() => {
    if (closed.current || state.current.busy) return;
    if (state.current.dirty) {
      quiet.current = true;
      setAsking(true);
      return;
    }
    void close();
  }, [close]);

  useImperativeHandle(ref, () => ({ close, requestClose }), [close, requestClose]);

  // Open on mount, give focus back to the opener on unmount.
  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) {
      const target = openingFocus(dialog, bodyRef.current, footerRef.current, role, noKeyboardOnTouch);
      if (target === dialog) dialog.tabIndex = -1;
      dialog.showModal();
      target.focus();
    }
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [noKeyboardOnTouch, role]);

  // Changes saved or undone meanwhile, or saving: nothing to ask about.
  const showDiscard = asking && dirty && !busy;
  // × was pressed while there was unsaved work, and then the work got saved (a field saves when it loses focus, which
  // the × press itself does): nothing is left to ask about, so close instead of leaving the window open.
  useEffect(() => {
    if (asking && !dirty && !busy && quiet.current) void close();
  }, [asking, dirty, busy, close]);
  // The question takes focus, so a keyboard or screen reader user meets it.
  useEffect(() => {
    if (showDiscard || confirmBox) discardRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [showDiscard, confirmBox]);

  // The on-screen keyboard: keep the dialog (and its buttons) inside the visible part of the window.
  useEffect(() => {
    const dialog = dialogRef.current;
    const vv = window.visualViewport;
    if (!dialog || !vv) return;
    const update = () => {
      const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      dialog.style.setProperty('--ad-vv-h', `${vv.height}px`);
      dialog.style.setProperty('--ad-kb', `${covered}px`);
      const focused = document.activeElement;
      if (covered > 0 && focused instanceof HTMLElement && dialog.contains(focused) && focused.matches('input, select, textarea')) {
        focused.scrollIntoView({ block: 'nearest' });
      }
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  // Backdrop: a press that starts and ends outside the box (not a text selection dragged out of it).
  const pressedOutside = useRef(false);
  const outside = (e: { clientX: number; clientY: number }) => {
    const box = dialogRef.current?.getBoundingClientRect();
    if (!box) return false;
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  };

  // Phone sheet, by touch: pull down anywhere on it, or flick, to close (the same ask as ×: Discard changes?, busy stays).
  useSheetPull(dialogRef, {
    isSheet: isSheetNow,
    canPull: useCallback(() => !state.current.busy && !closed.current, []),
    onPull: requestClose,
  });

  return (
    <dialog
      ref={dialogRef}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      className={cx(styles.dialog, confirmBox && styles.questionOnly, size === 'wide' && styles.wide, stackFooterOnPhone && styles.stack, fullScreenOnPhone && styles.full, backOnPhone && styles.backOnPhone, side && styles.side, className)}
      aria-labelledby={confirmBox ? discardId : titleId}
      aria-describedby={describedBy}
      // SearchBox inside clears its text on the first Escape here (and closes on the next).
      data-adaptive-dialog=""
      onInput={() => {
        quiet.current = false;
      }}
      onKeyDown={(e: KeyboardEvent<HTMLDialogElement>) => {
        quiet.current = false;
        // Tab goes round inside this dialog (a dialog opened from it looks after its own).
        if (e.key === 'Tab' && !e.defaultPrevented && dialogRef.current && (e.target as HTMLElement).closest('dialog') === dialogRef.current) {
          const target = tabWrapTarget(dialogRef.current, document.activeElement, e.shiftKey);
          if (target) {
            e.preventDefault();
            target.focus();
          }
          return;
        }
        // A control inside already handled it (SearchBox clears its text or asks the dialog to close via cancel).
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        // Ours to decide (busy, unsaved changes), not the browser's.
        e.preventDefault();
        // Esc in a search field with text clears the text first; the next Esc closes.
        const field = e.target;
        if (field instanceof HTMLInputElement && field.type === 'search' && field.value !== '') {
          clearField(field);
          return;
        }
        e.stopPropagation();
        if (showDiscard) setAsking(false);
        else requestClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onClose={() => {
        // Closed by the browser itself (not by us): treat it as a close.
        if (closed.current) return;
        closed.current = true;
        void release().then(() => state.current.onClose());
      }}
      onPointerDown={(e) => {
        if (!(e.target instanceof Node && discardRef.current?.contains(e.target))) quiet.current = false;
        pressedOutside.current = e.target === e.currentTarget && outside(e);
      }}
      onClick={(e: MouseEvent<HTMLDialogElement>) => {
        if (pressedOutside.current && e.target === e.currentTarget && outside(e)) requestClose();
        pressedOutside.current = false;
      }}
    >
      <div className={styles.header} data-sheet-grab="">
        <span className={styles.grabber} aria-hidden="true" />
        <div className={styles.heading}>
          {subtitle && subtitleFirst ? <p className={styles.subtitle}>{subtitle}</p> : null}
          <h2 id={titleId} className={styles.title} {...(titleSafe ? { 'data-ph-safe': '' } : {})}>
            {title}
          </h2>
          {subtitle && !subtitleFirst ? <p className={styles.subtitle}>{subtitle}</p> : null}
        </div>
        <button type="button" className={styles.close} aria-label="Close" aria-disabled={busy || undefined} onClick={requestClose}>
          <span aria-hidden="true">×</span>
          {backOnPhone ? (
            <svg className={styles.backIcon} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          ) : null}
        </button>
      </div>
      <div ref={bodyRef} className={styles.body}>
        {children}
      </div>
      {confirmBox ? (
        <div className={styles.discardScrim} data-no-sheet-pull="" onClick={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
          <div ref={discardRef} className={cx(styles.discard, styles.discardCard)} role="group" aria-labelledby={discardId}>
            <p id={discardId} className={styles.discardText} data-ph-safe="">
              <strong>{confirmBox.title}</strong>
              {` ${confirmBox.text}`}
            </p>
            <div className={styles.discardActions}>
              <Button variant="secondary" size="compact" onClick={requestClose} phSafe>{confirmBox.cancelLabel}</Button>
              <Button size="compact" onClick={() => { confirmBox.onGo(); void close(); }} data-testid={confirmBox.goTestId} phSafe>{confirmBox.goLabel}</Button>
            </div>
          </div>
        </div>
      ) : null}
      {showDiscard ? (
        <div className={discardBox ? styles.discardScrim : styles.discardPlain}>
        <div ref={discardRef} className={cx(styles.discard, discardBox && styles.discardCard)} role="group" aria-labelledby={discardId}>
          <p id={discardId} className={styles.discardText} data-ph-safe="">
            <strong>{discardTitle ?? 'Discard changes?'}</strong>
            {discardText ? ` ${discardText}` : null}
          </p>
          <div className={styles.discardActions}>
            <Button variant="secondary" size="compact" onClick={() => setAsking(false)} phSafe>
              {discardKeepLabel}
            </Button>
            <Button variant="danger" size="compact" onClick={() => void close()} phSafe>
              {discardCloseLabel}
            </Button>
          </div>
        </div>
        </div>
      ) : null}
      {footer ? (
        <div ref={footerRef} className={styles.footer}>
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * Where focus starts (UI rules §5.7): a confirm starts on its safe button (the first in the footer, Cancel); a form on
 * its [autofocus] field or its first control, but never on a native picker (that pops open: its search box, else the
 * dialog itself). With noKeyboardOnTouch a touch screen starts on the dialog itself, so no keyboard pops up.
 */
function openingFocus(
  dialog: HTMLDialogElement,
  body: HTMLElement | null,
  footer: HTMLElement | null,
  role: 'dialog' | 'alertdialog',
  noKeyboardOnTouch: boolean,
): HTMLElement {
  if (noKeyboardOnTouch && isTouchScreen()) return dialog;
  if (role === 'alertdialog') return footer?.querySelector<HTMLElement>('button') ?? dialog;
  const first = body?.querySelector<HTMLElement>('[autofocus]') ?? body?.querySelector<HTMLElement>(FOCUSABLE) ?? null;
  if (first?.matches(PICKER)) return body?.querySelector<HTMLElement>('input[type="search"]:not(:disabled)') ?? dialog;
  return first ?? dialog;
}

/** Empties a (React-controlled) field the way typing would, so its onChange runs. */
function clearField(field: HTMLInputElement) {
  // The native setter, called on this field (React ignores a plain `field.value = ''`).
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setValue?.call(field, '');
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
