'use client';

import Link from 'next/link';
import { useState } from 'react';
import { IsoDateSchema, METRIC_CATALOGUE, isMetricInRange } from '@caltracker/shared';
import { Button, ErrorText, TextField, type FieldError } from '@/components/ui';
import { ClientCombobox, clientName, type ComboClient } from '@/components/client-combobox/client-combobox';
import { failureCode } from '@/lib/action-errors';
import { useLocalToday } from '@/lib/local-today';
import { metricsTabHref } from '@/lib/metrics-paths';
import { saveMetricEntry } from '../clients/[clientId]/metrics/actions';
import styles from './calculators.module.css';

/**
 * "Save to a client": the result goes to the client's Metrics as a coach-entered Body fat or VO2 max value on the date
 * measured, through the same server action (and RLS) as "+ Log metric". Nothing new is stored anywhere else.
 */
export function SaveToClient({
  metricKey,
  value,
  clients,
}: {
  metricKey: 'body_fat_pct' | 'vo2_max';
  /** The stored value (%, mL/kg/min), already rounded to the 1 decimal shown; null while there is no result. */
  value: number | null;
  clients: readonly ComboClient[];
}) {
  const today = useLocalToday();
  const metric = METRIC_CATALOGUE[metricKey];
  const [client, setClient] = useState<ComboClient | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [id, setId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [saved, setSaved] = useState<{ client: ComboClient; text: string } | null>(null);

  const measuredOn = date ?? today;
  const parsedDate = IsoDateSchema.safeParse(measuredOn);
  const dateError = !parsedDate.success ? 'Pick a date.' : parsedDate.data > today ? "The date can't be in the future." : null;
  const inRange = value !== null && isMetricInRange(metricKey, value);
  const reason = value === null ? 'Fill in the calculator first.' : !inRange ? `${metric.label} must be ${metric.min}–${metric.max} to save.` : null;

  async function save() {
    setSaved(null);
    setError(null);
    if (!client) {
      setError({ code: 'calc_client_required' });
      return;
    }
    if (value === null || !inRange || dateError || !parsedDate.success) return;
    setPending(true);
    try {
      const outcome = await saveMetricEntry({ id, clientId: client.id, metricKey, measuredOn: parsedDate.data, value });
      if (outcome.ok) {
        const unit = metricKey === 'body_fat_pct' ? ' %' : ' mL/kg/min';
        setSaved({ client, text: `${metric.label} ${value.toFixed(1)}${unit} saved for ${clientName(client)} on ${parsedDate.data}.` });
        // The next save is a new entry, not an edit of this one.
        setId(crypto.randomUUID());
      } else {
        setError({ code: outcome.code });
      }
    } catch (e) {
      setError({ code: failureCode(e, 'metric_save_failed') });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.save} aria-labelledby={`save-${metricKey}`}>
      <h2 id={`save-${metricKey}`} className={styles.sectionHeading} data-ph-safe="">
        Save to a client
      </h2>
      {clients.length === 0 ? (
        <p className={styles.muted} data-ph-safe="">
          No clients yet. Invite one from Clients to save results to their Metrics.
        </p>
      ) : (
        <>
          <div className={styles.saveRow}>
            <ClientCombobox
              clients={clients}
              label="Client"
              placeholder="Pick a client"
              committed={client ? clientName(client) : ''}
              onPick={(c) => {
                setClient(c);
                setSaved(null);
                setError(null);
              }}
              onClear={() => setClient(null)}
              clearLabel="Clear client"
              dropdown={{ prefix: 'Client:' }}
              className={styles.saveClient}
            />
            <TextField
              label="Date measured"
              type="date"
              name="measured-on"
              value={measuredOn}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              error={dateError ? { code: 'date_required', text: dateError } : undefined}
              className={styles.saveDate}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void save()}
            pending={pending}
            disabled={reason !== null || dateError !== null}
            disabledReason={reason ?? dateError ?? undefined}
            data-ph-capture-attribute-label={`calculator_save_${metricKey}`}
          >
            {pending ? 'Saving…' : client ? `Save to ${client.firstName || 'client'}’s Metrics` : 'Save to Metrics'}
          </Button>
          {/* Seen here; read out with the button (its disabledReason). */}
          {reason ? (
            <p className={styles.muted} aria-hidden="true" data-ph-safe="">
              {reason}
            </p>
          ) : null}
          {error ? <ErrorText code={error.code} /> : null}
          <p role="status" className={styles.savedLine}>
            {saved ? (
              <>
                <span aria-hidden="true">✓ </span>
                {saved.text}{' '}
                <Link href={metricsTabHref(saved.client.id)}>Open {saved.client.firstName || 'their'} Metrics</Link>
              </>
            ) : null}
          </p>
        </>
      )}
    </section>
  );
}
