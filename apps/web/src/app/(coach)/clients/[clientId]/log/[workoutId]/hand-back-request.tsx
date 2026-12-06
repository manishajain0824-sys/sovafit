'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { useBrowserSupabase, useChanges, useOnWake } from '../../../../messages/use-realtime';
import { HAND_BACK_POLL_MS, handBackBannerText, requestedAtOf, showHandBackBanner } from './hand-back-request-model';
import styles from './session.module.css';

/**
 * While the coach logs a client's workout the client can ask for it back from their phone (request_workout_hand_back).
 * This banner appears the moment the ask lands (the log's row changes over Realtime, with a read on open, on wake and
 * every HAND_BACK_POLL_MS as the fallback). "Hand back" is the logger's own hand back (it sends what is typed first);
 * "Keep logging" hides this ask only.
 */
export function HandBackRequest({
  logId,
  clientFirstName,
  active,
  busy,
  onHandBack,
}: {
  logId: string;
  clientFirstName: string;
  /** The session is still the coach's and open (not finished, not already being handed back). */
  active: boolean;
  busy: boolean;
  onHandBack: () => void;
}) {
  const supabase = useBrowserSupabase();
  const [requestedAt, setRequestedAt] = useState<string | null>(null);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);

  const read = useCallback(() => {
    void supabase
      .from('workout_logs')
      .select('hand_back_requested_at')
      .eq('id', logId)
      .maybeSingle()
      .then(({ data, error }) => {
        // A failed read keeps what is shown; the next change, wake or poll tries again.
        if (!error) setRequestedAt(requestedAtOf(data?.hand_back_requested_at));
      });
  }, [supabase, logId]);

  useChanges(supabase, 'hand-back-request', [{ table: 'workout_logs', filter: `id=eq.${logId}` }], {
    onChange: (_table, row) => setRequestedAt(requestedAtOf(row.hand_back_requested_at)),
    onReady: read,
  });
  useOnWake(read);
  useEffect(() => {
    const timer = setInterval(read, HAND_BACK_POLL_MS);
    return () => clearInterval(timer);
  }, [read]);

  if (!showHandBackBanner(requestedAt, dismissedAt, active)) return null;
  return (
    <div className={styles.handBackAsk} role="status" data-testid="hand-back-request">
      <p className={styles.handBackAskText}>{handBackBannerText(clientFirstName)}</p>
      <div className={styles.actions}>
        <Button className={styles.big} onClick={onHandBack} pending={busy}>
          Hand back
        </Button>
        <Button variant="secondary" className={styles.big} onClick={() => setDismissedAt(requestedAt)} disabled={busy}>
          Keep logging
        </Button>
      </div>
    </div>
  );
}
