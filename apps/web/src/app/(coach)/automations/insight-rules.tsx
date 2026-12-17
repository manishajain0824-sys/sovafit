'use client';

import { useId, useRef, useState } from 'react';
import { Button, Card, ErrorText, TextField } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { CLIENT_CARDS, INSIGHT_RULES, cleanRuleParams, type ClientCardId, type ClientCardState, type InsightRule, type RuleParams, type RuleSetting } from '@/lib/insights';
import { useAfterAction } from '@/lib/page-refresh';
import { saveClientCard, saveInsightRule } from '../insights/actions';
import styles from './automations.module.css';

/**
 * The I1 rules (insights for you, never sent to a client): each starts OFF. They apply to all clients; an insight shows
 * on the Insights page and in the bell. The numbers have bounds, the database checks them again on save.
 */
export function InsightRules({ settings, cards }: { settings: RuleSetting[]; cards: ClientCardState }) {
  return (
    <>
    <section className={`${styles.stack} ${styles.rules}`} aria-label="Insight rules" data-testid="insight-rules">
      <div>
        <h2 className={styles.title}>Insights for you</h2>
        <p className={styles.caption}>These look for patterns in your clients&apos; data and tell only you. Nothing is sent to a client. All start off.</p>
      </div>
      {INSIGHT_RULES.map((rule) => (
        <RuleCard key={rule.key} rule={rule} initial={settings.find((s) => s.key === rule.key) ?? null} />
      ))}
    </section>
    <section className={`${styles.stack} ${styles.rules}`} aria-label="Cards for your clients" data-testid="client-cards">
      <div>
        <h2 className={styles.title}>Cards on your clients&apos; screens</h2>
        <p className={styles.caption}>These show a card to every client on their own phone. Both start off.</p>
      </div>
      {CLIENT_CARDS.map((c) => (
        <CardSwitch key={c.id} id={c.id} name={c.name} summary={c.summary} initial={cards[c.id]} />
      ))}
    </section>
    </>
  );
}

function CardSwitch({ id, name, summary, initial }: { id: ClientCardId; name: string; summary: string; initial: boolean }) {
  const after = useAfterAction();
  const labelId = useId();
  const busy = useRef(false);
  const [on, setOn] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ReturnType<typeof failureCode> | null>(null);

  async function flip() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const r = await saveClientCard({ card: id, enabled: !on });
      if (!r.ok) {
        setError(r.code);
        return;
      }
      setOn(!on);
      await after();
    } catch (e) {
      setError(failureCode(e, 'automation_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Card className={styles.card} aria-labelledby={labelId} data-automation={id}>
      <div className={styles.toggleRow}>
        <span className={styles.toggleText}>
          <h3 id={labelId} className={styles.title}>
            {name}
          </h3>
          <span className={styles.caption}>{summary}</span>
        </span>
        <button type="button" role="switch" aria-checked={on} aria-labelledby={labelId} aria-busy={pending} className={styles.switch} onClick={() => void flip()} data-testid={`switch-${id}`}>
          <span className={styles.srOnly}>{on ? 'On' : 'Off'}</span>
        </button>
      </div>
      <p className={styles.caption}>{on ? 'On' : 'Off. Clients see no card.'}</p>
      {error ? <ErrorText code={error} /> : null}
    </Card>
  );
}

function RuleCard({ rule, initial }: { rule: InsightRule; initial: RuleSetting | null }) {
  const after = useAfterAction();
  const labelId = useId();
  const busy = useRef(false);
  const [saved, setSaved] = useState({ enabled: initial?.enabled ?? false, params: initial?.params ?? {} });
  const [params, setParams] = useState<RuleParams>(saved.params);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<ReturnType<typeof failureCode> | null>(null);
  const bad = cleanRuleParams(rule.key, params) === null;
  const dirty = JSON.stringify(params) !== JSON.stringify(saved.params);

  async function commit(next: { enabled: boolean; params: RuleParams }) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setStatus('');
    try {
      const r = await saveInsightRule({ key: rule.key, enabled: next.enabled, params: next.params });
      if (!r.ok) {
        setError(r.code);
        return;
      }
      setSaved(next);
      setParams(next.params);
      setStatus('Saved');
      await after();
    } catch (e) {
      setError(failureCode(e, 'automation_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Card className={styles.card} aria-labelledby={labelId} data-automation={rule.key}>
      <div className={styles.toggleRow}>
        <span className={styles.toggleText}>
          <h3 id={labelId} className={styles.title}>
            {rule.name}
          </h3>
          <span className={styles.caption}>{rule.summary}</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={saved.enabled}
          aria-labelledby={labelId}
          aria-busy={pending}
          className={styles.switch}
          onClick={() => {
            // Turning off never needs valid numbers; turning on does.
            if (saved.enabled) void commit({ enabled: false, params: saved.params });
            else if (!bad) void commit({ enabled: true, params });
          }}
          data-testid={`switch-${rule.key}`}
        >
          <span className={styles.srOnly}>{saved.enabled ? 'On' : 'Off'}</span>
        </button>
      </div>
      <p className={styles.caption}>{saved.enabled ? 'On' : 'Off. Nothing is looked for until you switch it on.'}</p>
      {rule.fields.length > 0 ? (
        <div className={styles.fields}>
          {rule.fields.map((f) => (
            <TextField
              key={f.id}
              label={`${f.label} (${f.unit})`}
              type="number"
              inputMode="numeric"
              min={f.min}
              max={f.max}
              value={String(params[f.id] ?? f.default)}
              hint={`${f.min} to ${f.max}`}
              error={cleanRuleParams(rule.key, { [f.id]: params[f.id] }) === null ? { code: 'automation_invalid' } : undefined}
              onChange={(e) => setParams({ ...params, [f.id]: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
            />
          ))}
        </div>
      ) : null}
      {error ? <ErrorText code={error} /> : null}
      <p className={styles.status} aria-live="polite">
        {pending ? 'Saving…' : status}
      </p>
      {rule.fields.length > 0 ? (
        <div className={styles.actions}>
          <span className={styles.spacer} />
          <Button variant="primary" size="compact" pending={pending} disabled={!dirty || bad} disabledReason={bad ? 'Check the numbers' : !dirty ? 'No changes to save' : undefined} onClick={() => void commit({ enabled: saved.enabled, params })}>
            Save changes
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
