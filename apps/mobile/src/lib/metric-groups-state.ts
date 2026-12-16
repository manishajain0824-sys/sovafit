// Which Metrics groups the client folded away, remembered on this phone (AsyncStorage), per user. Pure helpers, unit tested.
import { METRIC_GROUP_IDS, type MetricGroupId } from '@caltracker/shared';

export const metricGroupsKey = (userId: string) => `caltracker.metricGroupsCollapsed.${userId}`;

/** The saved list of collapsed group ids; anything missing, corrupt or unknown reads as "all open". */
export function parseCollapsed(raw: string | null): MetricGroupId[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is MetricGroupId => typeof x === 'string' && (METRIC_GROUP_IDS as readonly string[]).includes(x));
  } catch {
    return [];
  }
}

export function toggleCollapsed(collapsed: readonly MetricGroupId[], id: MetricGroupId): MetricGroupId[] {
  return collapsed.includes(id) ? collapsed.filter((x) => x !== id) : [...collapsed, id];
}

/** "BODY, 4 metrics, expanded" */
export function groupHeaderLabel(title: string, count: number, expanded: boolean): string {
  return `${title}, ${count} ${count === 1 ? 'metric' : 'metrics'}, ${expanded ? 'expanded' : 'collapsed'}`;
}
