'use client';

import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { clearDeviceCopies, unsentWork, type Unsent } from '@/lib/device-copies';
import { openRef } from '@/lib/open-layer';
import styles from './sign-out.module.css';

export const UNSENT_LINE: Record<Exclude<Unsent, 'none'>, string> = {
  some: "Some workout changes on this device aren't saved yet. Signing out removes them.",
  maybe: 'Some workout changes on this device may not be saved yet. Signing out removes them.',
};

/**
 * "Sign out?", a native modal dialog (a bottom sheet on an iPhone). It posts to /auth/sign-out, which ends this
 * browser's session only. The device's copies hold client data: they go before the sign-out is sent (lib/device-copies).
 * `ask` opens it; false when it couldn't open.
 */
export function useSignOutQuestion(userId: string) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const [unsent, setUnsent] = useState<Unsent>('none');
  const ask = (known: Unsent = unsentWork(userId)): boolean => {
    setUnsent(known);
    try {
      openRef(ref);
    } catch {
      // Told below.
    }
    return ref.current?.open === true;
  };
  const question = (
    <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} aria-describedby={bodyId}>
      <span className={styles.grab} aria-hidden="true" />
      <h2 id={titleId} className={styles.title} data-ph-safe="">Sign out?</h2>
      <div id={bodyId} className={styles.body} data-ph-safe="">
        <p>You&apos;ll need your email and password to sign back in on this device.</p>
        {unsent === 'none' ? null : <p>{UNSENT_LINE[unsent]}</p>}
      </div>
      <form action="/auth/sign-out" method="post" className={styles.actions} onSubmit={() => clearDeviceCopies(userId)}>
        <Button type="submit" data-ph-capture-attribute-label="sign_out" phSafe>
          Sign out
        </Button>
        <Button variant="secondary" onClick={() => ref.current?.close()} phSafe>
          Stay signed in
        </Button>
      </form>
    </dialog>
  );
  return { ask, question };
}
