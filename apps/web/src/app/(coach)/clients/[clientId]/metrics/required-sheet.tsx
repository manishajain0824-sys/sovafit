'use client';

import { useRef, useState } from 'react';
import { metricUnit, requirableMetrics, toggleRequired, type CustomMetricRecord, type ErrorCode, type Units } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import formStyles from '@/components/forms/forms.module.css';
import pin from '@/app/(coach-shell)/home/home.module.css';
import { setClientRequiredMetrics, setRequiredMetricsForAll } from './actions';
import styles from './metrics.module.css';

/**
 * "Required metrics" (owner, 5 Dec): which metrics this client must keep. A required metric always shows on their
 * Metrics and in Log a metric, with a lock and "Required by <coach>": they can move it but not hide or delete it.
 * Everything else the client arranges themselves in the app (hide, reorder, add their own). One switch per metric (the
 * six built-in ones and the coach's metrics for all clients or for this client); each change saves at once. "Use for
 * all clients" copies this set to every client of the workspace, after a confirm. Metrics the client added themselves
 * are never required (they can delete them); they show on the Metrics tab as "Added by <Name>".
 */
export function RequiredMetricsSheet({
  client,
  units,
  customs,
  required: initial,
  onClose,
}: {
  client: { id: string; firstName: string };
  units: Units;
  customs: readonly CustomMetricRecord[];
  required: readonly string[];
  onClose: () => void;
}) {
  const name = client.firstName.trim() || 'this client';
  const list = requirableMetrics(customs, client.id);
  const [required, setRequired] = useState<string[]>(() => list.map((d) => d.key as string).filter((k) => initial.includes(k)));
  const [error, setError] = useState<ErrorCode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [allBusy, setAllBusy] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const ownCount = customs.filter((c) => c.created_by_role === 'client' && c.client_id === client.id && c.archived_at === null).length;

  function toggle(key: string, label: string, on: boolean) {
    const next = toggleRequired(required, key, on, list);
    setRequired(next);
    setError(null);
    setNotice(`${label} ${on ? 'required' : 'no longer required'}.`);
    const run = queue.current.then(() => setClientRequiredMetrics(client.id, next));
    queue.current = run.catch(() => undefined);
    run
      .then((outcome) => {
        if (!outcome.ok) setError(outcome.code);
      })
      .catch((e: unknown) => setError(failureCode(e, 'metric_layout_save_failed')));
  }

  async function applyToAll() {
    setAllBusy(true);
    setError(null);
    try {
      await queue.current;
      const outcome = await setRequiredMetricsForAll(required);
      if (!outcome.ok) return setError(outcome.code);
      setConfirmAll(false);
      setNotice(`Required metrics set for ${outcome.clients} ${outcome.clients === 1 ? 'client' : 'clients'}.`);
    } catch (e) {
      setError(failureCode(e, 'metric_layout_save_failed'));
    } finally {
      setAllBusy(false);
    }
  }

  return (
    <AdaptiveDialog
      historyId="required-metrics"
      title="Required metrics"
      subtitle={`Required metrics always show for ${name}, who can move them but not hide or delete them. ${name} arranges the rest in the app.`}
      onClose={onClose}
      busy={allBusy}
      footer={
        <p className={pin.pinStatus} role="status" aria-live="polite" data-testid="required-metrics-status">
          {notice ?? 'Changes save straight away.'}
        </p>
      }
    >
      <div className={pin.pinBody} data-testid="required-metrics-body">
        <ul className={pin.pinList} aria-label={`Required metrics for ${name}`}>
          {list.map((d) => {
            const on = required.includes(d.key);
            const unit = d.kind === 'percent' ? '%' : metricUnit(d, units);
            const sub = [unit, d.custom ? (d.clientId ? `only for ${name}` : 'all clients') : null].filter(Boolean).join(' · ');
            return (
              <li key={d.key} className={pin.pinRow} data-testid="required-metric-row" data-key={d.key} data-required={on}>
                <span className={pin.dragSpace} aria-hidden="true" />
                <span className={pin.who}>
                  <span id={`required-${d.key}`} className={pin.pinName} data-ph-safe={d.custom ? undefined : ''}>
                    {d.label}
                  </span>
                  {sub ? <span className={pin.sub}>{sub}</span> : null}
                </span>
                <span className={styles.requiredWord} aria-hidden="true">
                  Required
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`Required: ${d.label}`}
                  className={cx(formStyles.switch)}
                  onClick={() => toggle(d.key, d.label, !on)}
                >
                  <span className={formStyles.srOnly}>{on ? 'On' : 'Off'}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {ownCount > 0 ? (
          <p className={styles.groupNote} data-ph-safe="">
            {ownCount === 1
              ? `${name} added 1 metric in the app. It shows on the Metrics tab as “Added by ${name}” and can’t be required.`
              : `${name} added ${ownCount} metrics in the app. They show on the Metrics tab as “Added by ${name}” and can’t be required.`}
          </p>
        ) : null}

        {confirmAll ? (
          <div className={styles.requiredAll} role="group" aria-label="Use for all clients">
            <p className={styles.groupNote}>
              {required.length === 0
                ? 'No metric will be required for any client. This replaces what is required for each client now. Each client keeps their own order and hidden metrics.'
                : `Every client will have these ${required.length} required ${required.length === 1 ? 'metric' : 'metrics'} (a metric made for one client stays theirs only). This replaces what is required for each client now. Each client keeps their own order and hidden metrics.`}
            </p>
            <span className={styles.requiredAllButtons}>
              <Button variant="secondary" size="compact" onClick={() => setConfirmAll(false)} disabled={allBusy}>
                Cancel
              </Button>
              <Button size="compact" onClick={() => void applyToAll()} pending={allBusy}>
                {allBusy ? 'Saving…' : 'Use for all clients'}
              </Button>
            </span>
          </div>
        ) : (
          <Button variant="secondary" size="compact" className={styles.newMetric} onClick={() => setConfirmAll(true)}>
            Use for all clients…
          </Button>
        )}
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}
