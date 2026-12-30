'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { clockLabel, shownUntilLabel, type ReportVersionLine } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { loadReportEarlierWords } from './earlier-words';
import styles from './earlier-versions.module.css';

type Status = 'idle' | 'loading' | 'loaded' | 'failed';

function whenLabel(row: ReportVersionLine, now: Date): string {
  if (row.kind === 'now') return 'In the chat now';
  const at = row.at ?? '';
  if (row.kind === 'until') return shownUntilLabel(at, now);
  return `Last version, ${row.kind === 'lastDeleted' ? 'deleted' : 'removed'} ${clockLabel(at, now)}`;
}

/**
 * The line under the reported words ("Edited 2 times") and, once tapped, the earlier versions. The page sends only the
 * label; the words load on the tap, through a server action that takes just the report id.
 */
export function EarlierVersions({ reportId, label }: { reportId: string; label: string }) {
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const seq = useRef(0); // a late answer from an earlier load never overwrites a newer one
  const openRef = useRef(false);
  const shownLabel = useRef(label);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [rows, setRows] = useState<ReportVersionLine[]>([]);

  const load = async (force = false) => {
    if (inFlight.current && !force) return; // two quick taps load once
    const mine = ++seq.current;
    inFlight.current = true;
    setStatus('loading');
    let next: Status = 'failed';
    let got: ReportVersionLine[] = [];
    try {
      const r = await loadReportEarlierWords(reportId);
      // Nothing to show is not an empty panel: it takes the failed state (the approved text, with Try again).
      if (r.ok && r.rows.length > 0) {
        got = r.rows;
        next = 'loaded';
      }
    } catch {
      next = 'failed';
    }
    if (mine !== seq.current) return;
    inFlight.current = false;
    setRows(got);
    setStatus(next);
  };

  // The page refreshed and the line changed (an edit, a delete): old rows must not stay.
  useEffect(() => {
    if (shownLabel.current === label) return;
    shownLabel.current = label;
    seq.current += 1;
    inFlight.current = false;
    setRows([]);
    if (openRef.current) void load(true);
    else setStatus('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the label changes
  }, [label]);

  const onToggle = () => {
    const next = !open;
    openRef.current = next;
    setOpen(next);
    if (next && (status === 'idle' || status === 'failed')) void load();
  };

  const now = new Date();
  return (
    <div className={styles.wrap} data-testid="report-earlier">
      <button ref={toggle} type="button" className={styles.toggle} aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <span data-ph-safe="">{label}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={styles.chevron}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <span role="status" className={styles.srOnly}>
        {status === 'loading' ? 'Loading earlier versions' : ''}
      </span>
      <div id={panelId} className={styles.panel} hidden={!open}>
        {status === 'loading' ? (
          <div aria-hidden="true" className={styles.loading} data-testid="report-loading">
            <i /><i /><i /><i />
          </div>
        ) : null}
        {status === 'failed' ? (
          <div className={styles.failed}>
            <ErrorText code="report_earlier_words_failed" />
            <Button
              variant="secondary"
              size="compact"
              onClick={() => {
                toggle.current?.focus(); // the Try again button goes while it loads; focus stays on the line
                void load(true);
              }}
            >
              Try again
            </Button>
          </div>
        ) : null}
        {status === 'loaded' ? (
          <ol className={styles.versions}>
            {rows.map((row, i) => (
              <li key={i} className={styles.version} data-testid="report-version">
                <p className={styles.when}>{whenLabel(row, now)}</p>
                {row.asReported ? <p className={styles.asReported}>As reported</p> : <p className={styles.words}>{row.body}</p>}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}
