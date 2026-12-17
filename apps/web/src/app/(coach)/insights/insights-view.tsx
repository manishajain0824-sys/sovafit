'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { Button, ErrorText, PainterCard, SectionLabel, TextAreaField } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  STATUS_LABEL,
  SUFFICIENCY_LABEL,
  actionHref,
  actionLog,
  evidenceView,
  filterByCategory,
  isClosed,
  listSummary,
  periodText,
  weekText,
  type Category,
  type DraftRow,
  type InsightAction,
  type InsightRow,
} from '@/lib/insights';
import { useAfterAction } from '@/lib/page-refresh';
import { actOnInsight } from './actions';
import styles from './insights.module.css';

/**
 * Coach > Insights and alerts (I1 PR 6, mockup 2). Patterns Sovafit noticed in a client's data; only the coach sees
 * them. The list is filtered by category (links, so the address says what is open); one open insight shows its
 * evidence, period, baseline, data sufficiency, actions and status. Actions go through act_on_insight and are recorded.
 * Words: facts and the period, "Not logged" never 0, never a cause.
 */
export function InsightsView({
  rows,
  drafts,
  basePath,
  category,
  openId,
  clientScoped = false,
}: {
  rows: InsightRow[];
  drafts: DraftRow[];
  /** The page's own address (no query), for the filter and open links. */
  basePath: string;
  category: Category | 'all';
  openId: string | null;
  /** One client's tab: no client name on each row. */
  clientScoped?: boolean;
}) {
  const shown = filterByCategory(rows, category);
  const open = shown.filter((r) => !isClosed(r.status));
  const closed = shown.filter((r) => isClosed(r.status));
  const selected = rows.find((r) => r.id === openId) ?? null;
  const href = (cat: Category | 'all', id: string | null) => {
    const q = new URLSearchParams();
    if (cat !== 'all') q.set('category', cat);
    if (id) q.set('open', id);
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <div className={styles.page}>
      <nav aria-label="Filter by category" className={styles.filters}>
        {(['all', ...CATEGORIES] as const).map((c) => (
          <Link key={c} href={href(c, selected?.id ?? null)} className="chip" aria-current={c === category ? 'true' : undefined} data-selected={c === category ? '' : undefined} data-testid={`insight-filter-${c}`}>
            {c === 'all' ? 'All' : CATEGORY_LABEL[c]}
          </Link>
        ))}
      </nav>

      {drafts.length > 0 ? (
        <section aria-label="Weekly check-in drafts" className={styles.block}>
          <SectionLabel>Weekly check-in drafts</SectionLabel>
          <ul className={styles.list}>
            {drafts.map((d) => (
              <li key={d.id}>
                <Link href={`/insights/drafts/${d.id}`} className={styles.row} data-testid="draft-row">
                  <span className={styles.rowMain}>
                    <span className={styles.rowTitle}>{clientScoped ? weekText(d.weekStart) : `Weekly check-in: ${d.clientName}`}</span>
                    <span className={styles.rowSub}>{clientScoped ? 'Draft. Not sent yet.' : `${weekText(d.weekStart)}. Draft, not sent yet.`}</span>
                  </span>
                  <span className={styles.status}>Draft</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className={styles.split}>
        <section aria-label="Open insights" className={styles.block}>
          <SectionLabel>Open insights</SectionLabel>
          {open.length === 0 ? (
            <p className={styles.empty} data-testid="insights-empty">
              Nothing to look at. Insights show here when an I1 rule is on and finds a pattern.
            </p>
          ) : (
            <ul className={styles.list}>
              {open.map((r) => (
                <InsightRowLink key={r.id} r={r} selected={r.id === selected?.id} href={href(category, r.id)} clientScoped={clientScoped} />
              ))}
            </ul>
          )}
          {closed.length > 0 ? (
            <>
              <SectionLabel>Closed</SectionLabel>
              <ul className={styles.list}>
                {closed.map((r) => (
                  <InsightRowLink key={r.id} r={r} selected={r.id === selected?.id} href={href(category, r.id)} clientScoped={clientScoped} />
                ))}
              </ul>
            </>
          ) : null}
        </section>

        {selected ? <InsightDetail key={selected.id} r={selected} closeHref={href(category, null)} /> : null}
      </div>
    </div>
  );
}

function InsightRowLink({ r, selected, href, clientScoped }: { r: InsightRow; selected: boolean; href: string; clientScoped: boolean }) {
  return (
    <li>
      <Link href={href} className={cx(styles.row, selected && styles.rowSelected)} aria-current={selected ? 'true' : undefined} data-testid="insight-row" data-insight-id={r.id}>
        <span className={styles.rowMain}>
          <span className={styles.rowTitle}>{clientScoped ? r.title : `${r.clientName}: ${r.title}`}</span>
          <span className={styles.rowSub}>{listSummary(r)}</span>
        </span>
        <span className={styles.status}>{STATUS_LABEL[r.status]}</span>
      </Link>
    </li>
  );
}

const ACTIONS: { action: InsightAction; label: (name: string) => string }[] = [
  { action: 'message', label: (n) => `Message ${n}` },
  { action: 'send_form', label: () => 'Send form' },
  { action: 'schedule_checkin', label: () => 'Schedule check-in' },
  { action: 'review_targets', label: () => 'Review targets' },
];

function InsightDetail({ r, closeHref }: { r: InsightRow; closeHref: string }) {
  const router = useRouter();
  const after = useAfterAction();
  const busy = useRef(false);
  const noteId = useId();
  const [status, setStatus] = useState(r.status);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ReturnType<typeof failureCode> | null>(null);
  const [note, setNote] = useState(r.coachNote ?? '');
  const [saved, setSaved] = useState('');
  const [log, setLog] = useState(actionLog(r.actions));
  const ev = evidenceView(r.ruleKey, r.evidence);
  const first = r.clientName.split(' ')[0] ?? r.clientName;
  const closed = isClosed(status);

  async function run(action: InsightAction, text?: string, go?: string | null) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setSaved('');
    try {
      const res = await actOnInsight(text === undefined ? { id: r.id, action } : { id: r.id, action, note: text });
      if (!res.ok) {
        setError(res.code);
        return;
      }
      setStatus(res.status as typeof r.status);
      setLog((l) => [...l, ({ note: 'Added a private note', dismiss: 'Dismissed', reopen: 'Reopened', monitor: 'Set to Monitoring', reviewed: 'Marked reviewed', resolve: 'Resolved' } as Record<string, string>)[action] ?? 'Action recorded']);
      if (action === 'note') setSaved('Note saved');
      await after();
      if (go) router.push(go);
    } catch (e) {
      setError(failureCode(e, 'insight_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <PainterCard variant="hero" className={styles.detail} data-testid="insight-detail" aria-labelledby={`${noteId}-h`}>
      <div className={styles.detailHead}>
        <div>
          <p className={styles.kicker}>{CATEGORY_LABEL[r.category]}</p>
          <h2 id={`${noteId}-h`} className={styles.detailTitle}>
            {r.clientName}: {r.title}
          </h2>
        </div>
        <Link href={closeHref} className={styles.close} aria-label="Close insight">
          Close
        </Link>
      </div>
      <p className={styles.plain}>{r.summary}</p>

      <dl className={styles.facts}>
        <div>
          <dt>Period</dt>
          <dd>{periodText(r.periodStart, r.periodEnd)}</dd>
        </div>
        <div>
          <dt>Data</dt>
          <dd>{SUFFICIENCY_LABEL[r.sufficiency]}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd data-testid="insight-status">{STATUS_LABEL[status]}</dd>
        </div>
      </dl>

      <section aria-label="Evidence">
        <SectionLabel as="h3">Evidence</SectionLabel>
        {ev.table ? (
          <table className={styles.table}>
            <thead>
              <tr>{ev.table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {ev.table.rows.map((row, i) => (
                <tr key={i}>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {ev.lines.length > 0 ? (
          <dl className={styles.lines}>
            {ev.lines.map((l) => (
              <div key={l.label}>
                <dt>{l.label}</dt>
                <dd>{l.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {ev.baseline ? <p className={styles.plain}>{ev.baseline}</p> : null}
        {ev.areas ? <p className={styles.plain}>{ev.areas}</p> : null}
        <p className={styles.caption}>This does not say why.</p>
      </section>

      {closed ? (
        <div className={styles.actions}>
          <Button variant="secondary" size="compact" pending={pending} onClick={() => void run('reopen')}>
            Reopen
          </Button>
        </div>
      ) : (
        <section aria-label="Actions" className={styles.actions}>
          {ACTIONS.map((a) => (
            <Button key={a.action} variant="secondary" size="compact" disabled={pending} onClick={() => void run(a.action, undefined, actionHref(a.action, r.clientId))}>
              {a.label(first)}
            </Button>
          ))}
          <Button variant="quiet" size="compact" disabled={pending} onClick={() => void run('reviewed')}>
            Mark reviewed
          </Button>
          <Button variant="quiet" size="compact" disabled={pending} onClick={() => void run('monitor')}>
            Monitor
          </Button>
          <Button variant="quiet" size="compact" disabled={pending} onClick={() => void run('resolve')}>
            Resolve
          </Button>
          <Button variant="quiet" size="compact" disabled={pending} onClick={() => void run('dismiss')}>
            Dismiss
          </Button>
        </section>
      )}

      <div className={styles.noteBox}>
        <TextAreaField label="Private note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} hint={`${note.length} of 500. Only you see this.`} />
        <Button variant="secondary" size="compact" disabled={pending || note.trim() === ''} onClick={() => void run('note', note)}>
          Add private note
        </Button>
      </div>

      {error ? <ErrorText code={error} /> : null}
      <p className={styles.caption} aria-live="polite">
        {saved}
      </p>
      <p className={styles.caption}>Status: {STATUS_LABEL[status]}. Actions you take are recorded here.</p>
      {log.length > 0 ? (
        <ul className={styles.log} aria-label="What you did">
          {log.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
    </PainterCard>
  );
}
