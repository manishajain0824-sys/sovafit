'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useId, useRef, useState } from 'react';
import { Card, ErrorText } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { setClientWorkoutSwap } from '../../settings-actions';
import styles from './settings.module.css';

/** The switch's label, with the client's first name (approved swap mockup). */
export const swapSwitchLabel = (firstName: string) => `Let ${firstName} swap today’s workout or build their own`;
export const SWAP_SWITCH_HELP = 'They can pick a workout they’ve done before, or add exercises as they go. You’ll see what they did instead.';

/**
 * Client › Settings › Training: lets this client swap today's workout for a past one or build their own (off by default).
 * Saves at once; a failed save puts the switch back and says so.
 */
export function WorkoutSwapCard({ clientId, firstName, initial }: { clientId: string; firstName: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  // A second tap while one save is going is ignored (the switch stays focusable: aria-busy, not disabled).
  const busy = useRef(false);
  const headingId = useId();
  const labelId = useId();
  const helpId = useId();

  async function toggle() {
    if (busy.current) return;
    busy.current = true;
    const next = !on;
    setOn(next);
    setPending(true);
    setSaved(false);
    setError(null);
    try {
      const outcome = await setClientWorkoutSwap(clientId, next);
      if (!outcome.ok) {
        setOn(!next);
        setError(outcome.code);
        return;
      }
      setOn(outcome.on);
      setSaved(true);
    } catch (e) {
      setOn(!next);
      setError(failureCode(e, 'client_swap_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Card aria-labelledby={headingId} data-testid="training-settings">
      <h3 id={headingId} className={styles.title}>
        Training
      </h3>
      <div className={styles.toggleRow}>
        <span className={styles.toggleText}>
          <span id={labelId} className={styles.toggleLabel}>
            {swapSwitchLabel(firstName)}
          </span>
          <span id={helpId} className={styles.caption}>
            {SWAP_SWITCH_HELP}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={labelId}
          aria-describedby={helpId}
          aria-busy={pending}
          className={styles.switch}
          onClick={() => void toggle()}
          data-testid="workout-swap-switch"
        >
          <span className={styles.srOnly}>{on ? 'On' : 'Off'}</span>
        </button>
      </div>
      <p className={styles.status} aria-live="polite" data-testid="workout-swap-status">
        {pending ? 'Saving…' : saved ? 'Saved' : ''}
      </p>
      {error ? <ErrorText code={error} /> : null}
    </Card>
  );
}
