'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { AdaptiveDialog, Button, Card, ErrorText } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { countWorkspaceClients, setClientWorkoutSwap, setWorkoutSwapForAll } from '../settings-actions';
import styles from './settings.module.css';

/** The switch's label (workout swap mockup, 8 Dec 2026). */
export const SWAP_SWITCH_LABEL = 'Client can swap workouts';
/** What on and off mean, with the client's first name. */
export const swapSwitchHelp = (firstName: string) =>
  `On: ${firstName} can swap today’s workout for any workout in their program. Off: they can only swap on days where you added alternates.`;

const clientsLabel = (n: number) => `${n} ${n === 1 ? 'client' : 'clients'}`;

/**
 * Client › Settings › Training: whether this client may swap today's workout for any workout in their program (off by
 * default; off, they can still pick the alternates the coach added to a program day). Saves at once; a failed save puts
 * the switch back and says so. "Apply to all clients…" sets it for every client, and optionally for new ones.
 */
export function WorkoutSwapCard({ clientId, firstName, initial }: { clientId: string; firstName: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [allOpen, setAllOpen] = useState(false);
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
    setStatus('');
    setError(null);
    try {
      const outcome = await setClientWorkoutSwap(clientId, next);
      if (!outcome.ok) {
        setOn(!next);
        setError(outcome.code);
        return;
      }
      setOn(outcome.on);
      setStatus('Saved');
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
            {SWAP_SWITCH_LABEL}
          </span>
          <span id={helpId} className={styles.caption}>
            {swapSwitchHelp(firstName)}
          </span>
          <span className={styles.allRow}>
            <Button variant="secondary" size="compact" onClick={() => setAllOpen(true)} data-testid="workout-swap-all">
              Apply to all clients…
            </Button>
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
        {pending ? 'Saving…' : status}
      </p>
      {error ? <ErrorText code={error} /> : null}
      {allOpen ? (
        <SwapForAllDialog
          initialOn={on}
          onClose={() => setAllOpen(false)}
          onApplied={(nextOn, clients) => {
            setAllOpen(false);
            setOn(nextOn);
            setError(null);
            setStatus(`Applied to ${clientsLabel(clients)}`);
          }}
        />
      ) : null}
    </Card>
  );
}

/** "Workout swaps for all clients": On or Off for every client, and "Also use this for new clients". */
export function SwapForAllDialog({
  initialOn,
  onClose,
  onApplied,
}: {
  initialOn: boolean;
  onClose: () => void;
  onApplied: (on: boolean, clients: number) => void;
}) {
  const [choice, setChoice] = useState(initialOn);
  const [newClients, setNewClients] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const name = useId();
  useEffect(() => {
    let live = true;
    // Without it the dialog says "all your clients".
    countWorkspaceClients().then(
      (n) => live && setCount(n),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  async function apply() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const outcome = await setWorkoutSwapForAll(choice, newClients);
      if (!outcome.ok) {
        setError(outcome.code);
        return;
      }
      onApplied(outcome.on, outcome.clients);
    } catch (e) {
      setError(failureCode(e, 'client_swap_save_failed'));
    } finally {
      setSaving(false);
    }
  }

  const options = [
    { on: true, title: 'On: let all clients swap', sub: 'Today’s workout for any workout in their program' },
    { on: false, title: 'Off: only when I add alternates', sub: 'Clients see Swap only on days with alternates' },
  ];
  return (
    <AdaptiveDialog
      historyId="workout-swap-all"
      title="Workout swaps for all clients"
      subtitle={`${count === null ? 'Applies to all your clients.' : `Applies to your ${clientsLabel(count)}.`} You can still change single clients afterwards.`}
      onClose={onClose}
      busy={saving}
      footer={
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void apply()} pending={saving} data-testid="workout-swap-all-apply">
            {count === null ? 'Apply to all clients' : `Apply to ${clientsLabel(count)}`}
          </Button>
        </div>
      }
    >
      <fieldset className={styles.options}>
        <legend className={styles.srOnly}>Workout swaps</legend>
        {options.map((o) => (
          <label key={String(o.on)} className={styles.option} data-on={choice === o.on}>
            <input type="radio" name={name} checked={choice === o.on} onChange={() => setChoice(o.on)} className={styles.radio} />
            <span className={styles.toggleText}>
              <span className={styles.toggleLabel}>{o.title}</span>
              <span className={styles.caption}>{o.sub}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className={styles.check}>
        <input type="checkbox" checked={newClients} onChange={(e) => setNewClients(e.target.checked)} data-testid="workout-swap-all-new" />
        <span>Also use this for new clients</span>
      </label>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}
