'use client';

import { useId } from 'react';
import type { MetricScope } from './actions';
import styles from './metrics.module.css';

/**
 * "Who it's for" on a new metric: This client only / All clients, as a segmented control (the chosen one is a white
 * pill with an ink border), with a line saying where the metric will show.
 */
export function MetricScopeChoice({
  scope,
  onChange,
  clientFirstName,
}: {
  scope: MetricScope;
  onChange: (scope: MetricScope) => void;
  clientFirstName: string;
}) {
  const legendId = useId();
  const hintId = useId();
  const name = clientFirstName.trim() || 'this client';
  return (
    <div className={styles.scopeField} role="group" aria-labelledby={legendId} aria-describedby={hintId}>
      <span id={legendId} className={styles.scopeLegend} data-ph-safe="">
        Who it’s for
      </span>
      <ul className={`${styles.ranges} ${styles.scopeChoice}`}>
        {(['client', 'all'] as const).map((s) => (
          <li key={s} style={{ display: 'contents' }}>
            <button type="button" className={styles.range} aria-pressed={scope === s} onClick={() => onChange(s)} data-ph-safe="">
              {s === 'client' ? 'This client only' : 'All clients'}
            </button>
          </li>
        ))}
      </ul>
      <span id={hintId} className={styles.scopeSub}>
        {scope === 'client' ? `Only on ${name}’s Metrics. You can show it for all clients later.` : 'On every client’s Metrics, now and later.'}
      </span>
    </div>
  );
}
