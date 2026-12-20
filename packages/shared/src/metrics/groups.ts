/** Metrics screen groups (owner-approved): pure membership and order, so the apps never decide it. */
export const METRIC_GROUP_IDS = ['body', 'fitness', 'heart_sleep', 'other'] as const;
export type MetricGroupId = (typeof METRIC_GROUP_IDS)[number];

export const METRIC_GROUP_TITLES: Record<MetricGroupId, string> = {
  body: 'BODY',
  fitness: 'FITNESS',
  heart_sleep: 'HEART AND SLEEP',
  other: 'OTHER',
};

/** The Group choice on Add a metric and Change group… (MJ 19 Dec), in group order. */
export const METRIC_GROUP_LABELS: Record<MetricGroupId, string> = {
  body: 'Body',
  fitness: 'Fitness',
  heart_sleep: 'Heart and sleep',
  other: 'Other',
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

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

export function isMetricGroupId(v: unknown): v is MetricGroupId {
  return typeof v === 'string' && (METRIC_GROUP_IDS as readonly string[]).includes(v);
}

/** A stored group (custom_metrics.metric_group); missing or unknown reads as Other. */
export function toMetricGroupId(v: unknown): MetricGroupId {
  return isMetricGroupId(v) ? v : 'other';
}

/** The groups chosen for custom metrics, by metric key (custom:<id>). */
export type ChosenMetricGroups = Readonly<Record<string, MetricGroupId>>;

/** Each custom metric's key with its stored group (Other when none or unknown). */
export function customMetricGroups(customs: readonly { id: string; metric_group?: string | null }[]): Record<string, MetricGroupId> {
  const out: Record<string, MetricGroupId> = {};
  for (const c of customs) out[`custom:${c.id}`] = toMetricGroupId(c.metric_group);
  return out;
}

/**
 * The group of a metric id: a built-in metric always keeps its own group; a custom one goes where it was put
 * (`chosen`), and Other when nothing was chosen; unknown ids go to Other.
 */
export function metricGroupOf(key: string, chosen?: ChosenMetricGroups): MetricGroupId {
  if (has(GROUP_OF, key)) return GROUP_OF[key]!;
  return chosen && has(chosen, key) ? toMetricGroupId(chosen[key]) : 'other';
}

export interface MetricGroup<T> {
  id: MetricGroupId;
  title: string;
  count: number;
  items: T[];
}

/** Items split into groups in the fixed group order, each keeping the incoming order; empty groups are left out. */
export function groupMetrics<T>(items: readonly T[], keyOf: (item: T) => string, chosen?: ChosenMetricGroups): MetricGroup<T>[] {
  return METRIC_GROUP_IDS.map((id) => {
    const inGroup = items.filter((i) => metricGroupOf(keyOf(i), chosen) === id);
    return { id, title: METRIC_GROUP_TITLES[id], count: inGroup.length, items: inGroup };
  }).filter((g) => g.count > 0);
}
