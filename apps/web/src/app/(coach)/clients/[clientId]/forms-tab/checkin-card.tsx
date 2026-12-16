'use client';

import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ButtonLink, Card, ErrorText, SelectField } from '@/components/ui';
import { saveCheckin } from '@/app/(coach)/automations/actions';
import { HistoryList } from '@/app/(coach)/automations/automations-view';
import cardStyles from '@/app/(coach)/automations/automations.module.css';
import { failureCode } from '@/lib/action-errors';
import { CHECKIN_TIMES, WEEKDAYS, nextRunText, timeLabel, type RunRow, type ScheduleRow } from '@/lib/automations';
import { useClientPageRefresh } from '@/lib/client-page-refresh';

type Client = { id: string; firstName: string };
export type CheckinData = { schedule: ScheduleRow | null; zone: string | null; runs: RunRow[] };

/**
 * Client > Forms > Check-in schedule (A1 PR 3, mockup 5): a form, a weekday, a time (in the client's time zone) and
 * every 1 to 4 weeks, with one switch. Below it, what the automations did for this client (triggered, sent, delivered,
 * cancelled). Off until the coach switches it on; the database refuses a paused or removed client.
 */
export function CheckinCard({ client, templates, checkin, readOnly }: { client: Client; templates: { id: string; name: string }[]; checkin: CheckinData; readOnly: boolean }) {
  const refresh = useClientPageRefresh();
  const labelId = useId();
  const busy = useRef(false);
  const s = checkin.schedule;
  const [saved, setSaved] = useState({ enabled: s?.enabled ?? false, nextRunAt: s?.nextRunAt ?? null });
  const [form, setForm] = useState({
    templateId: s?.templateId ?? templates[0]?.id ?? '',
    weekday: s?.weekday ?? 1,
    time: s?.time ?? '09:00',
    everyWeeks: s?.everyWeeks ?? 1,
  });
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);

  const noTemplate = templates.length === 0;
  const next = nextRunText(saved.nextRunAt, checkin.zone);

  async function save(enabled: boolean) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setStatus('');
    try {
      const r = await saveCheckin({ clientId: client.id, ...form, enabled });
      if (!r.ok) {
        setError(r.code);
        return;
      }
      setSaved({ enabled, nextRunAt: r.nextRunAt });
      setStatus(enabled ? 'Saved' : 'Switched off');
      refresh();
    } catch (e) {
      setError(failureCode(e, 'checkin_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const dirty = s === null || form.templateId !== s.templateId || form.weekday !== s.weekday || form.time !== s.time || form.everyWeeks !== s.everyWeeks;
  const disabledReason = noTemplate ? 'Create a form first' : !form.templateId ? 'Pick a form' : undefined;

  return (
    <section aria-labelledby={labelId} data-testid="checkin-card">
      <Card className={cardStyles.card}>
        <div className={cardStyles.toggleRow}>
          <span className={cardStyles.toggleText}>
            <h3 id={labelId} className={cardStyles.title}>
              Weekly check-in
            </h3>
            <span className={cardStyles.caption}>
              Sends {client.firstName} a form on the day and time you pick, in their time zone, and reminds them once if it is not sent back.
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={saved.enabled}
            aria-labelledby={labelId}
            aria-busy={pending}
            className={cardStyles.switch}
            onClick={() => {
              if (readOnly || disabledReason) return setError(null);
              void save(!saved.enabled);
            }}
            aria-disabled={readOnly || disabledReason ? 'true' : undefined}
            data-testid="checkin-switch"
          >
            <span className={cardStyles.srOnly}>{saved.enabled ? 'On' : 'Off'}</span>
          </button>
        </div>
        {noTemplate ? (
          <p className={cardStyles.caption}>
            You have no forms yet. <Link href="/assessments/forms">Create one in Assessments › Forms</Link> to schedule it.
          </p>
        ) : null}
        <div className={cardStyles.fields}>
          <SelectField label="Form" value={form.templateId} disabled={readOnly || noTemplate} onChange={(e) => setForm({ ...form, templateId: e.target.value })}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Day" value={form.weekday} disabled={readOnly} onChange={(e) => setForm({ ...form, weekday: Number(e.target.value) })}>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </SelectField>
          <SelectField label="Time" value={form.time} disabled={readOnly} onChange={(e) => setForm({ ...form, time: e.target.value })}>
            {CHECKIN_TIMES.map((t) => (
              <option key={t} value={t}>
                {timeLabel(t)}
              </option>
            ))}
          </SelectField>
          <SelectField label="Every" value={form.everyWeeks} disabled={readOnly} onChange={(e) => setForm({ ...form, everyWeeks: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'week' : `${n} weeks`}
              </option>
            ))}
          </SelectField>
        </div>
        <p className={cardStyles.caption} data-testid="checkin-next">
          {saved.enabled ? (next ? `Next check-in: ${next} (${client.firstName}'s time)` : 'On') : 'Off. Nothing is sent until you switch it on.'}
        </p>
        {error ? <ErrorText code={error} /> : null}
        <p className={cardStyles.status} aria-live="polite">
          {pending ? 'Saving…' : status}
        </p>
        <div className={cardStyles.actions}>
          <ButtonLink href={`/automations?client=${client.id}`} variant="quiet">
            Reminders and nudges for {client.firstName}
          </ButtonLink>
          <span className={cardStyles.spacer} />
          {readOnly ? null : (
            <Button variant="primary" size="compact" pending={pending} disabled={!dirty || disabledReason !== undefined} disabledReason={disabledReason ?? (!dirty ? 'No changes to save' : undefined)} onClick={() => void save(saved.enabled)} phSafe>
              Save schedule
            </Button>
          )}
        </div>
      </Card>
      <HistoryList runs={checkin.runs} clients={null} title={`Automation history for ${client.firstName}`} />
    </section>
  );
}
