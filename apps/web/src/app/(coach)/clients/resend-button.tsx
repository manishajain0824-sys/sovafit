'use client';

import { useState, useTransition } from 'react';
import { errorMessage } from '@caltracker/shared';
import { Button } from '@/components/ui';
import { sendInvites } from './actions';
import { statusView, type StatusView } from './status-copy';
import { StatusChip } from './status-chip';

type Props = {
  email: string;
  firstName: string;
  lastName: string;
  /** "Resend" on pending invites, "Re-invite" on past clients. */
  label?: string;
  /** Names the row for screen readers, e.g. "Re-invite Sam Lee". */
  ariaLabel?: string;
};

/**
 * Sends an invite again; `message` is the result to show (a chip). Shared by Resend buttons and row menus. `id` is the
 * pending invite: nothing goes out if it was changed or cancelled meanwhile. A past client has none yet. `onAnswer` also
 * gets each result, for a list whose row may be gone once it has reloaded.
 */
export function useResendInvite(
  { id, email, firstName, lastName }: { id?: string; email: string; firstName: string; lastName: string },
  onAnswer?: (view: StatusView | null) => void,
) {
  const [message, setMessage] = useState<StatusView | null>(null);
  // Not the transition's own pending: that lasts until the list has refreshed, after the result already shows.
  const [pending, setPending] = useState(false);
  const [, startTransition] = useTransition();

  function resend() {
    setMessage(null);
    setPending(true);
    startTransition(async () => {
      try {
        const outcome = await sendInvites([{ email, firstName, lastName, ...(id ? { inviteId: id } : {}) }]);
        if (!outcome.ok) return setMessage({ text: errorMessage(outcome.code), tone: 'warning' });
        const result = outcome.results[0];
        const view = result ? statusView(result.status, result.message) : null;
        setMessage(view);
        onAnswer?.(view);
      } finally {
        setPending(false);
      }
    });
  }
  return { resend, pending, message };
}

export function ResendButton({ email, firstName, lastName, label = 'Resend', ariaLabel }: Props) {
  const { resend, pending, message } = useResendInvite({ email, firstName, lastName });
  return (
    <>
      <Button variant="quiet" size="compact" onClick={resend} pending={pending} aria-label={pending ? undefined : ariaLabel}>
        {pending ? 'Sending…' : label}
      </Button>
      {message ? <span role="status"><StatusChip view={message} /></span> : null}
    </>
  );
}
