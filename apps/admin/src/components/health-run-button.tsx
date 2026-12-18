'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import styles from './admin.module.css';
import { runHealthCheck } from '@/app/(admin)/overview/actions';

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={styles.linkButton} disabled={pending}>
      {pending ? 'Running…' : label}
    </button>
  );
}

/** Run now, with feedback: "Running…" while it works, then what happened. */
export function HealthRunButton({ label = 'Run now' }: { label?: string }) {
  const [state, action] = useActionState(runHealthCheck, 'idle');
  return (
    <form action={action} className={styles.healthRun}>
      <Submit label={label} />
      <span role="status" className={styles.panelNote}>
        {state === 'ran' ? 'Checked just now' : state === 'recent' ? 'Ran less than a minute ago. Try again shortly.' : ''}
      </span>
    </form>
  );
}
