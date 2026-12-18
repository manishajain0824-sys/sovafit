'use client';

import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Chip, ErrorText, SelectField, TextAreaField, TextField, type ChipTone } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import {
  AUTOMATIONS,
  HISTORY_NAME,
  WORDING_BODY_MAX,
  WORDING_TITLE_MAX,
  builtInText,
  cleanParams,
  defaultParams,
  historyLine,
  validateAutomationWording,
  wordingIssueText,
  type AutomationParams,
  type AutomationSpec,
  type RunRow,
  type SettingRow,
} from '@/lib/automations';
import { useAfterAction } from '@/lib/page-refresh';
import { saveAutomation } from './actions';
import styles from './automations.module.css';

export type ClientOption = { id: string; name: string };

export const statusTone = (status: string): ChipTone =>
  status === 'delivered' || status === 'done' ? 'success' : status === 'skipped' ? 'warning' : 'neutral';

/**
 * Coach > Automations (A1 PR 3, mockup 1). One card per ready-made automation, all OFF until the coach switches them
 * on. The scope is "All my clients" (each client gets their own separate message, never a broadcast) or one client,
 * whose own setting overrides the all-clients one. Numbers have bounds; the wording editor names a banned word as you
 * type (shared catalogue; the database checks again on save).
 */
export function AutomationsView({
  clients,
  clientId,
  rows,
  runs,
}: {
  clients: ClientOption[];
  /** The client the page is scoped to, else null (all my clients). */
  clientId: string | null;
  rows: SettingRow[];
  runs: RunRow[];
}) {
  const router = useRouter();
  const nameOf = new Map(clients.map((c) => [c.id, c.name]));
  const scopeName = clientId ? (nameOf.get(clientId) ?? 'this client') : null;
  return (
    <div className={styles.page}>
      <div className={styles.scope}>
        <SelectField
          label="Applies to"
          value={clientId ?? ''}
          onChange={(e) => router.push(e.target.value ? `/automations?client=${e.target.value}` : '/automations')}
          data-testid="automations-scope"
        >
          <option value="">All my clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <p className={styles.scopeNote}>
          {scopeName
            ? `Only ${scopeName}. This overrides your All my clients setting for them.`
            : 'Every client gets their own separate message when it applies to them. Nothing is sent to everyone at once.'}
        </p>
      </div>

      <section className={styles.stack} aria-label="Ready-made automations">
        {AUTOMATIONS.map((spec) => (
          <AutomationCard
            key={`${clientId ?? 'all'}-${spec.key}`}
            spec={spec}
            clientId={clientId}
            scopeName={scopeName}
            own={rows.find((r) => r.key === spec.key && r.clientId === clientId) ?? null}
            inherited={clientId ? (rows.find((r) => r.key === spec.key && r.clientId === null) ?? null) : null}
          />
        ))}
        <Card className={styles.card}>
          <h2 className={styles.title}>Weekly check-in</h2>
          <p className={styles.caption}>
            Set up on each client&apos;s Forms tab (a form, a day and a time in their time zone), because each client can have a different form and day.
          </p>
        </Card>
      </section>

      <HistoryList runs={runs} clients={clientId ? null : nameOf} title={scopeName ? `Recent for ${scopeName}` : 'Recent activity'} />
    </div>
  );
}

function AutomationCard({
  spec,
  clientId,
  scopeName,
  own,
  inherited,
}: {
  spec: AutomationSpec;
  clientId: string | null;
  scopeName: string | null;
  own: SettingRow | null;
  inherited: SettingRow | null;
}) {
  const after = useAfterAction();
  const labelId = useId();
  const busy = useRef(false);
  // What shows matches the database: each field is this scope's own, else (for one client) the all-clients one, else
  // the built-in default; the switch is the own row's, else the all-clients row's, else off.
  const [saved, setSaved] = useState({
    enabled: (own ?? inherited)?.enabled ?? false,
    params: { ...defaultParams(spec), ...(inherited?.params ?? {}), ...(own?.params ?? {}) },
    wording: own?.wording ?? inherited?.wording ?? null,
    hasOwn: own !== null,
  });
  const [params, setParams] = useState<AutomationParams>(saved.params);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(saved.wording ?? builtInText(spec.key));
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<ReturnType<typeof failureCode> | null>(null);

  const issue = editing ? validateAutomationWording(draft) : null;
  const shownText = editing ? draft : (saved.wording ?? builtInText(spec.key));
  const dirty = JSON.stringify(params) !== JSON.stringify(saved.params) || (editing && JSON.stringify(draft) !== JSON.stringify(saved.wording ?? builtInText(spec.key)));
  const usesAll = clientId !== null && !saved.hasOwn;

  async function commit(next: { enabled: boolean; params: AutomationParams; wording: { title: string; body: string } | null }) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setStatus('');
    try {
      const r = await saveAutomation({ clientId, key: spec.key, enabled: next.enabled, params: next.params, wording: next.wording });
      if (!r.ok) {
        setError(r.code);
        return;
      }
      setSaved({ ...next, hasOwn: true });
      setParams(next.params);
      setEditing(false);
      setStatus('Saved');
      await after();
    } catch (e) {
      setError(failureCode(e, 'automation_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const wordingToSave = () => {
    if (!editing) return saved.wording;
    const builtIn = builtInText(spec.key);
    return draft.title.trim() === builtIn.title && draft.body.trim() === builtIn.body ? null : { title: draft.title.trim(), body: draft.body.trim() };
  };

  async function reset() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const r = await saveAutomation({ clientId, key: spec.key, enabled: null, params: {}, wording: null });
      if (!r.ok) {
        setError(r.code);
        return;
      }
      const base = { ...defaultParams(spec), ...(inherited?.params ?? {}) };
      setSaved({ enabled: inherited?.enabled ?? false, params: base, wording: inherited?.wording ?? null, hasOwn: false });
      setParams(base);
      setDraft(inherited?.wording ?? builtInText(spec.key));
      setEditing(false);
      setStatus('Now using your All my clients setting');
      await after();
    } catch (e) {
      setError(failureCode(e, 'automation_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const bad = cleanParams(spec.key, params) === null;

  return (
    <Card className={styles.card} aria-labelledby={labelId} data-automation={spec.key}>
      <div className={styles.toggleRow}>
        <span className={styles.toggleText}>
          <h2 id={labelId} className={styles.title}>
            {spec.name}
          </h2>
          <span className={styles.caption}>{spec.summary}</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={saved.enabled}
          aria-labelledby={labelId}
          aria-busy={pending}
          className={styles.switch}
          onClick={() => {
            // Turning off never needs valid numbers (it keeps what was saved); turning on does.
            if (saved.enabled) void commit({ enabled: false, params: saved.params, wording: saved.wording });
            else if (!bad && issue === null) void commit({ enabled: true, params, wording: wordingToSave() });
          }}
          data-testid={`switch-${spec.key}`}
        >
          <span className={styles.srOnly}>{saved.enabled ? 'On' : 'Off'}</span>
        </button>
      </div>
      <p className={styles.caption}>
        {usesAll ? `Using your All my clients setting (${saved.enabled ? 'on' : 'off'}).` : saved.enabled ? 'On' : 'Off. Nothing is sent until you switch it on.'}
      </p>

      <div className={styles.fields}>
        {spec.fields.map((f) =>
          f.kind === 'number' ? (
            <TextField
              key={f.id}
              label={`${f.label} (${f.unit})`}
              type="number"
              inputMode="numeric"
              min={f.min}
              max={f.max}
              value={String(params[f.id] ?? f.default)}
              hint={`${f.min} to ${f.max} ${f.unit}`}
              error={cleanParams(spec.key, { [f.id]: params[f.id] }) === null ? { code: 'automation_invalid' } : undefined}
              onChange={(e) => setParams({ ...params, [f.id]: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
            />
          ) : (
            <label key={f.id} className={styles.check}>
              <input type="checkbox" checked={params[f.id] === true} onChange={(e) => setParams({ ...params, [f.id]: e.target.checked })} />
              {f.label}
            </label>
          ),
        )}
      </div>

      <div>
        <p className={styles.previewLabel}>{scopeName ? `What ${scopeName} sees` : 'What your clients see'}</p>
        {editing ? (
          <div className={styles.stack} data-wording-editor>
            <TextField label="Title" value={draft.title} maxLength={WORDING_TITLE_MAX + 20} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            <TextAreaField label="Message" rows={3} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} hint={`${draft.body.length} of ${WORDING_BODY_MAX}. {workout} becomes the workout's name.`} />
            {issue ? (
              <div data-wording-error>
                <ErrorText code={issue.issue === 'banned' ? 'wording_banned' : 'wording_invalid'}>{wordingIssueText(issue)}</ErrorText>
              </div>
            ) : null}
          </div>
        ) : (
          <p className={styles.preview} data-wording-preview>
            <b>{shownText.title}</b> {shownText.body}
          </p>
        )}
      </div>

      {error ? <ErrorText code={error} /> : null}
      <p className={styles.status} aria-live="polite">
        {pending ? 'Saving…' : status}
      </p>
      <div className={styles.actions}>
        {!editing ? (
          <Button variant="quiet" size="compact" onClick={() => { setEditing(true); setDraft(saved.wording ?? builtInText(spec.key)); }}>
            Edit message
          </Button>
        ) : (
          <>
            <Button variant="quiet" size="compact" onClick={() => { setEditing(false); setError(null); }}>
              Cancel
            </Button>
            {saved.wording ? (
              <Button variant="quiet" size="compact" onClick={() => setDraft(builtInText(spec.key))}>
                Reset to default
              </Button>
            ) : null}
          </>
        )}
        {clientId && saved.hasOwn ? (
          <Button variant="quiet" size="compact" onClick={() => void reset()}>
            Use All my clients setting
          </Button>
        ) : null}
        <span className={styles.spacer} />
        <Button
          variant="primary"
          size="compact"
          pending={pending}
          disabled={!dirty || issue !== null || bad}
          disabledReason={issue ? wordingIssueText(issue) : bad ? 'Check the numbers' : !dirty ? 'No changes to save' : undefined}
          onClick={() => void commit({ enabled: saved.enabled, params, wording: wordingToSave() })}
        >
          Save changes
        </Button>
      </div>
    </Card>
  );
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

/** What the automations did: triggered, sent, delivered, cancelled or not sent (with the reason). Newest first. */
export function HistoryList({ runs, clients, title }: { runs: RunRow[]; clients: Map<string, string> | null; title: string }) {
  return (
    <Card className={styles.card} data-testid="automation-history">
      <h2 className={styles.title}>{title}</h2>
      {runs.length === 0 ? (
        <p className={styles.empty}>Nothing yet. Automations start off; once one is on, what it did shows here.</p>
      ) : (
        <ul className={styles.history}>
          {runs.map((r) => (
            <li key={r.id} className={styles.historyRow}>
              <span className={styles.historyMain}>
                <span className={styles.historyName}>{HISTORY_NAME[r.key] ?? r.key}</span>
                <span className={styles.caption}>
                  {[clients?.get(r.clientId), when(r.createdAt)].filter(Boolean).join(' · ')}
                </span>
              </span>
              <Chip tone={statusTone(r.status)} phSafe>
                {historyLine(r.status, r.reason)}
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
