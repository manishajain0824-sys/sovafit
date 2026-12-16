/** Metrics screen groups (owner-approved): pure membership and order, so the apps never decide it. */
export const METRIC_GROUP_IDS = ['body', 'fitness', 'heart_sleep', 'other'] as const;
export type MetricGroupId = (typeof METRIC_GROUP_IDS)[number];

export const METRIC_GROUP_TITLES: Record<MetricGroupId, string> = {
  body: 'BODY',
  fitness: 'FITNESS',
  heart_sleep: 'HEART AND SLEEP',
  other: 'OTHER',
};

const GROUP_OF: Record<string, MetricGroupId> = {
  weight_kg: 'body',
  body_fat_pct: 'body',
  smm_kg: 'body',
  waist_cm: 'body',
  lean_mass_kg: 'body',
  vo2_max: 'fitness',
  steps_count: 'fitness',
  resting_hr_bpm: 'heart_sleep',
  sleep_hours: 'heart_sleep',
  resp_rate_bpm: 'heart_sleep',
  hrv_ms: 'heart_sleep',
};

/** The group of a metric id; custom and unknown ids go to Other. */
export function metricGroupOf(key: string): MetricGroupId {
  return Object.prototype.hasOwnProperty.call(GROUP_OF, key) ? GROUP_OF[key]! : 'other';
}

export interface MetricGroup<T> {
  id: MetricGroupId;
  title: string;
  count: number;
  items: T[];
}

/** Items split into groups in the fixed group order, each keeping the incoming order; empty groups are left out. */
export function groupMetrics<T>(items: readonly T[], keyOf: (item: T) => string): MetricGroup<T>[] {
  return METRIC_GROUP_IDS.map((id) => {
    const inGroup = items.filter((i) => metricGroupOf(keyOf(i)) === id);
    return { id, title: METRIC_GROUP_TITLES[id], count: inGroup.length, items: inGroup };
  }).filter((g) => g.count > 0);
}
