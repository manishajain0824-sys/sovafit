import type { ClientRef } from '@/app/(coach)/clients/[clientId]/client';
import type { ClientShellRoute, ClientTabSegment } from '@/lib/client-shell-paths';
import { metricsTabHref } from '@/lib/metrics-paths';

/**
 * Links made before the tabs still land where they meant to: ?scan=1 on Metrics; ?assign, ?month and the calendar's
 * own ?view= and ?from= on Training, with all of them kept. /body (Metrics' old name) lands on Metrics, query kept.
 * Null: the address is right as it is.
 */
export function oldLinkTarget(route: ClientShellRoute, params: URLSearchParams): string | null {
  const base = `/clients/${encodeURIComponent(route.clientId)}`;
  const keep = (keys: string[] | null) => {
    const p = new URLSearchParams();
    for (const [k, v] of params) if (keys === null || keys.includes(k)) p.append(k, v);
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  if (route.tab === 'body') return `${metricsTabHref(encodeURIComponent(route.clientId))}${keep(null)}`;
  if (route.tab !== null) return null;
  if (params.has('scan')) return `${base}/metrics${keep(['scan'])}`;
  const training = ['month', 'view', 'from'];
  // ?assign=1 was Home's old Assign link: it still lands on Training (no dialog opens by itself any more).
  if (params.has('assign') || training.some((k) => params.has(k))) return `${base}/training${keep(training)}`;
  return null;
}

const TAB_TITLES: Partial<Record<ClientTabSegment, string>> = {
  training: 'Training',
  metrics: 'Metrics',
  limitations: 'Limitations & injuries',
  food: 'Food',
  nutrition: 'Nutrition',
  documents: 'Documents',
  forms: 'Forms',
  insights: 'Insights',
  settings: 'Settings',
};

/** The tab's title, as the server pages named it ("Training · Maya Patel · Clients · Sovafit"); null until known. */
export function shellTitle(tab: ClientTabSegment | null, client: ClientRef | null | undefined): string | null {
  if (!client) return null;
  return [tab ? TAB_TITLES[tab] : null, client.name, 'Clients', 'Sovafit'].filter(Boolean).join(' · ');
}
