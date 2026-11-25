'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { commitDiscard, pendingDiscard, subscribeDiscard, undoDiscard } from '@/lib/pending-discard';
import { UndoToast } from './undo-toast';

/**
 * "Form discarded · Undo" for 5 seconds after ✕ › Discard form, on whichever coach page the coach lands on (it is in
 * the coach layout). The delete runs when the toast is done, or straight away if the tab is closed; Undo cancels it
 * and goes back to the form.
 */
export function DiscardToast() {
  const router = useRouter();
  const pending = useSyncExternalStore(subscribeDiscard, pendingDiscard, () => null);
  const [failed, setFailed] = useState(false);

  // Leaving the site in the 5 seconds: discard now (best effort; if it doesn't get out, the draft is kept).
  useEffect(() => {
    const flush = () => void commitDiscard();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  if (failed) return <UndoToast text="Couldn't discard the form" onDone={() => setFailed(false)} />;
  if (!pending) return null;
  return (
    <UndoToast
      key={pending.id}
      text="Form discarded"
      onUndo={() => {
        const was = undoDiscard(pending.id);
        if (was) router.push(was.href);
      }}
      onDone={() => {
        void commitDiscard()
          .then((r) => {
            if (r && typeof r === 'object' && 'ok' in r && !r.ok) setFailed(true);
            router.refresh();
          })
          .catch(() => setFailed(true));
      }}
    />
  );
}
