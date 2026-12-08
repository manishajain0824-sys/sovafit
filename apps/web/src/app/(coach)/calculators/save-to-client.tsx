'use client';

import Link from 'next/link';
import { useState } from 'react';
import { IsoDateSchema, METRIC_CATALOGUE, ageOn, isMetricInRange } from '@caltracker/shared';
import { Button, ErrorText, TextField, type FieldError } from '@/components/ui';
import { ClientCombobox, clientName, type ComboClient } from '@/components/client-combobox/client-combobox';
import { failureCode } from '@/lib/action-errors';
import { useLocalToday } from '@/lib/local-today';
import { metricsTabHref } from '@/lib/metrics-paths';
import { saveMetricEntry } from '../clients/[clientId]/metrics/actions';
import styles from './calculators.module.css';

/** The clients "Save to a client" can pick: current, not paused. `ok: false` when they couldn't be loaded. */
export type ClientList =
  | {
      ok: true;
      clients: ComboClient[];
      pausedLeftOut: number;
      /** Clients' dates of birth (ISO) by id, for their age; a client who hasn't added one is missing. */
      birthDates: Record<string, string>;
    }
  | { ok: false };

/**
 * "Save to a client": the result goes to the client's Metrics as a coach-entered Body fat or VO2 max value on the date
 * measured, through the same server action (and RLS) as "+ Log metric". Nothing new is stored anywhere else.
 */
export function SaveToClient({
  metricKey,
  value,
  clientList,
  waiting,
  onClientAge,
}: {
  metricKey: 'body_fat_pct' | 'vo2_max';
  /** The stored value (%, mL/kg/min), already rounded to the 1 decimal shown; null while there is no result. */
  value: number | null;
  clientList: ClientList;
  /** Why there is no result yet (blank or highlighted fields), shown as Save's reason. */
  waiting: string;
  /** A client was picked: their age from their date of birth (null when they haven't added one), for the Age box. */
  onClientAge?: (age: number | null) => void;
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
  const reason = value === null ? waiting : !inRange ? `${metric.label} must be ${metric.min}–${metric.max} to save.` : null;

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

  const heading = (
    <h2 id={`save-${metricKey}`} className={styles.sectionHeading} data-ph-safe="">
      Save to a client
    </h2>
  );
  if (!clientList.ok) {
    return (
      <section className={styles.save} aria-labelledby={`save-${metricKey}`}>
        {heading}
        <ErrorText code="calc_clients_load_failed" />
      </section>
    );
  }
  const { clients, pausedLeftOut, birthDates } = clientList;
  const ageOf = (c: ComboClient): number | null => {
    const dob = birthDates[c.id];
    return dob ? ageOn(dob, today) : null;
  };
  const pickedAge = client ? ageOf(client) : null;
  return (
    <section className={styles.save} aria-labelledby={`save-${metricKey}`} data-calc-save="">
      {heading}
      {clients.length === 0 ? (
        <p className={styles.muted} data-ph-safe="">
          {pausedLeftOut > 0
            ? 'Every client is paused, so there is no one to save to. Make a client active on Clients first.'
            : 'No clients yet. Invite one from Clients to save results to their Metrics.'}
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
                onClientAge?.(ageOf(c));
                setSaved(null);
                setError(null);
              }}
              onClear={() => setClient(null)}
              clearLabel="Clear client"
              dropdown={{ prefix: 'Client:' }}
              className={styles.saveClient}
            />
            {client ? (
              <p className={styles.muted} data-testid="calc-client-age">
                {pickedAge !== null
                  ? `${clientName(client)} is ${pickedAge}, from their date of birth.`
                  : `${clientName(client)} hasn’t added a date of birth yet. Type their age above.`}
              </p>
            ) : null}
            {pausedLeftOut > 0 ? (
              <p className={styles.muted} data-ph-safe="">
                Paused clients aren’t listed: a value can’t be saved for them.
              </p>
            ) : null}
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
            variant="primary"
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
                <Link href={metricsTabHref(saved.client.id)}>Open {saved.client.firstName ? `${saved.client.firstName}’s` : 'their'} Metrics</Link>
              </>
            ) : null}
          </p>
        </>
      )}
    </section>
  );
}
