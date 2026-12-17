'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PainterCard, SectionLabel } from '@/components/ui';
import { isClosed, listSummary, loadInsights, needsLook, type InsightRow } from '@/lib/insights';
import { createBrowserSupabase } from '@/lib/supabase/client';
import styles from './insights.module.css';

const SHOWN = 3;

/**
 * Home: the newest open insights (I1), only when there are some. Coach-only rows read in the browser with the coach's own
 * token (RLS); a failed read shows nothing rather than a broken card.
 */
export function InsightsHomeCard({ workspaceId }: { workspaceId: string }) {
  const [rows, setRows] = useState<InsightRow[] | null>(null);
  useEffect(() => {
    let live = true;
    loadInsights(createBrowserSupabase(), workspaceId, { limit: 50 })
      .then((r) => live && setRows(r.filter((x) => !isClosed(x.status))))
      .catch(() => live && setRows(null));
    return () => {
      live = false;
    };
  }, [workspaceId]);
  if (!rows || rows.length === 0) return null;
  const fresh = needsLook(rows);
  return (
    <section aria-labelledby="home-insights-heading" data-testid="home-insights">
      <PainterCard variant="l1" className={styles.homeCard}>
        <SectionLabel id="home-insights-heading">Insights {fresh > 0 ? `(${fresh} to look at)` : ''}</SectionLabel>
        <ul className={styles.list}>
          {rows.slice(0, SHOWN).map((r) => (
            <li key={r.id}>
              <Link href={`/insights?open=${r.id}`} className={styles.row}>
                <span className={styles.rowMain}>
                  <span className={styles.rowTitle}>{`${r.clientName}: ${r.title}`}</span>
                  <span className={styles.rowSub}>{listSummary(r)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/insights" className={styles.close}>
          View all {rows.length}
        </Link>
      </PainterCard>
    </section>
  );
}
