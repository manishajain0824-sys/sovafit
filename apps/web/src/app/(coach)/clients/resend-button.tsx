'use client';

import { useState, useTransition } from 'react';
import { errorMessage } from '@caltracker/shared';
import { sendInvites } from './actions';
import { statusView, type StatusView } from './status-copy';

/** Sends an invite again; `message` is the result to show (a chip). Shared by Resend buttons and row menus. */
export function useResendInvite({ email, firstName, lastName }: { email: string; firstName: string; lastName: string }) {
  const [message, setMessage] = useState<StatusView | null>(null);
  const [pending, startTransition] = useTransition();

  function resend() {
    setMessage(null);
    startTransition(async () => {
      const outcome = await sendInvites([{ email, firstName, lastName }]);
      if (!outcome.ok) return setMessage({ text: errorMessage(outcome.code), tone: 'warning' });
      const result = outcome.results[0];
      setMessage(result ? statusView(result.status, result.message) : null);
    });
  }
  return { resend, pending, message };
}
