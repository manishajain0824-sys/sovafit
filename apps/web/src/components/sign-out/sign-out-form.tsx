'use client';

import { useRef, type MouseEvent, type ReactNode } from 'react';
import { clearDeviceCopies, unsentWork } from '@/lib/device-copies';
import { useSignOutQuestion } from './sign-out-question';

/**
 * A sign-out button without a question of its own (two-step set-up, the code step, "not a coach"): `children` is that
 * button. It signs out at once, except when this coach has workout work on this device that isn't saved: then it asks.
 * If the question can't open, signing out still works, and that work stays on the device.
 */
export function SignOutForm({ userId, className, children }: { userId: string; className?: string | undefined; children: ReactNode }) {
  const { ask, question } = useSignOutQuestion(userId);
  const keep = useRef(false);
  // On the click (the Enter key clicks too), not the submit: whoever listens for a sign-out must not hear one that waits.
  const onClick = (e: MouseEvent<HTMLFormElement>) => {
    if (!(e.target instanceof Element) || !e.target.closest('button')) return;
    const unsent = unsentWork(userId);
    keep.current = false;
    if (unsent === 'none') return;
    if (ask(unsent)) e.preventDefault();
    else keep.current = true;
  };
  return (
    <>
      <form action="/auth/sign-out" method="post" className={className} onClick={onClick} onSubmit={() => clearDeviceCopies(userId, { keepUnsentWork: keep.current })}>
        {children}
      </form>
      {question}
    </>
  );
}
