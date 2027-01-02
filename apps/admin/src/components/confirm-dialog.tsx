'use client';

import { createContext, useCallback, useContext, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionResult } from '@/lib/actions-shared';
import { FreshCodeField } from './fresh-code-field';
import { Button, ErrorText } from './ui';
import styles from './admin.module.css';

/** `tick` false: a line that isn't about something done here. */
type Report = (message: string, tick?: boolean) => void;
const StatusContext = createContext<Report | null>(null);

/**
 * One "done" line for a group of actions (a panel or a table). It sits outside the rows, so the message stays even
 * when the action removes its own row (a resent invite leaves "Needs attention").
 */
export function ActionStatus({ children }: { children: ReactNode }) {
  const [said, setSaid] = useState<{ message: string; tick: boolean } | null>(null);
  const report = useCallback<Report>((message, tick = true) => setSaid({ message, tick }), []);
  return (
    <StatusContext.Provider value={report}>
      {said?.message ? <p role="status" className={styles.status}>{said.tick ? '✓ ' : ''}{said.message}</p> : null}
      {children}
    </StatusContext.Provider>
  );
}

/** The nearest ActionStatus's reporter (null outside one), for actions with their own dialog or form. */
export function useActionStatus(): Report | null {
  return useContext(StatusContext);
}

/**
 * A support action behind a confirm dialog. `action` runs only after Confirm; its fields (children with `name`) are
 * sent as FormData. Errors stay in the dialog; success closes it, reports to the nearest ActionStatus and refreshes.
 */
export function ConfirmAction({
  label,
  title,
  confirmLabel,
  action,
  children,
  look = 'button',
  className,
  disabled = false,
  buttonProps,
  dialogClassName = '',
  titleClassName = '',
}: {
  label: ReactNode;
  title: string;
  confirmLabel: string;
  action: (formData: FormData) => Promise<ActionResult>;
  children?: ReactNode;
  look?: 'button' | 'link';
  className?: string | undefined;
  /** The opening button is disabled (say why next to it). */
  disabled?: boolean;
  /** Extra attributes for the opening button (a switch's role and state). */
  buttonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  dialogClassName?: string | undefined;
  titleClassName?: string | undefined;
}) {
  const report = useContext(StatusContext);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [ownMessage, setOwnMessage] = useState<string | null>(null);
  // Owner actions: the server asked for a fresh 6-digit code (the last one is over 10 minutes old).
  const [needsCode, setNeedsCode] = useState(false);

  function open() {
    setError(null);
    setNeedsCode(false);
    dialog.current?.showModal();
  }

  async function onSubmit(formData: FormData) {
    setPending(true);
    setError(null);
    const result = await action(formData);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      if (result.needsCode) setNeedsCode(true);
      return;
    }
    setNeedsCode(false);
    dialog.current?.close();
    if (report) report(result.message);
    else setOwnMessage(result.message);
    router.refresh();
  }

  return (
    <>
      <button {...buttonProps} type="button" onClick={open} disabled={disabled} className={className ?? (look === 'link' ? styles.linkButton : styles.actionButton)}>
        {label}
      </button>
      {ownMessage ? <p role="status" className={styles.status}>✓ {ownMessage}</p> : null}
      <dialog ref={dialog} aria-labelledby={titleId} className={`${styles.dialog} ${dialogClassName}`}>
        <form action={(fd) => void onSubmit(fd)} className={styles.dialogForm}>
          <h2 id={titleId} className={`${styles.dialogTitle} ${titleClassName}`}>{title}</h2>
          <div className={styles.dialogBody}>{children}</div>
          {needsCode ? <FreshCodeField key={error ?? ''} /> : null}
          <p className={styles.panelNote}>This goes in the audit log.</p>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className={styles.dialogActions}>
            <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button type="submit" pending={pending}>{confirmLabel}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
