import type { ActivityItem } from './activity';
import { adherencePercent, type Overview } from './data';
import type { SectionKey } from './layout';
import type { UpcomingRow } from './upcoming';

// A collapsed section keeps a one-line summary beside its heading (mockup "Collapsed sections"), so the number still
// shows: "6 clients · 82% · 5 PRs", "Maya Reyes, today", "4 clients", "Cora Lane finished … · 2 hours ago", "1 form".

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export type SummaryInput = {
  overview: Overview | null;
  upcoming: readonly Pick<UpcomingRow, 'clientName' | 'dayLabel'>[] | null;
  attentionClients: number;
  activity: readonly Pick<ActivityItem, 'text' | 'when'>[] | null;
  /** null when the forms failed to load (no summary rather than a wrong one). */
  pinned: number | null;
};

/** Each collapsible section's summary; absent while its data is loading or failed to load (and for Quick actions, Run
 * an assessment). */
export function collapsedSummaries(i: SummaryInput): Partial<Record<SectionKey, string>> {
  const out: Partial<Record<SectionKey, string>> = {};
  if (i.overview) {
    const pct = adherencePercent(i.overview);
    out.overview = [plural(i.overview.activeClients, 'client'), pct === null ? null : `${pct}%`, plural(i.overview.newPrs, 'PR')]
      .filter(Boolean)
      .join(' · ');
  }
  if (i.upcoming) {
    const next = i.upcoming[0];
    out.upcoming = next ? `${next.clientName}, ${/^(Today|Tomorrow)$/.test(next.dayLabel) ? next.dayLabel.toLowerCase() : next.dayLabel}` : 'Nothing planned';
  }
  out.attention = i.attentionClients > 0 ? plural(i.attentionClients, 'client') : 'Everyone’s on track';
  if (i.activity) {
    const last = i.activity[0];
    out.activity = last ? `${last.text} · ${last.when}` : 'Nothing yet';
  }
  if (i.pinned !== null) out.pinned = i.pinned > 0 ? plural(i.pinned, 'form') : 'None pinned';
  return out;
}
