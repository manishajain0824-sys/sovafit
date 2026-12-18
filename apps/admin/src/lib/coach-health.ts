import type { PillTone } from '@/components/pill';

/** admin_coach_health's tags: Active (0-3 days), Going quiet (4-13), Inactive (14+ or never). */
const HEALTH: Record<string, { label: string; tone: PillTone }> = {
  good: { label: 'Active', tone: 'lime' },
  quiet: { label: 'Going quiet', tone: 'tape' },
  inactive: { label: 'Inactive', tone: 'grey' },
};

export function coachHealth(tag: string): { label: string; tone: PillTone } {
  return HEALTH[tag] ?? HEALTH.inactive!;
}

/**
 * The Coaches / Overview "This week" cell, from admin_coaches: "Workouts made: 4, given to clients: 6 (3 clients)".
 * Built = new library workouts; assigned = single workouts put on clients' calendars plus programs assigned.
 */
export function coachWeekLabel(c: {
  workouts_built_week: number;
  workouts_assigned_week: number;
  programs_assigned_week: number;
  clients_assigned_week: number;
}): string {
  const assigned = c.workouts_assigned_week + c.programs_assigned_week;
  const clients = c.clients_assigned_week;
  const who = assigned > 0 ? ` (${clients} ${clients === 1 ? 'client' : 'clients'})` : '';
  return `Workouts made: ${c.workouts_built_week}, given to clients: ${assigned}${who}`;
}
