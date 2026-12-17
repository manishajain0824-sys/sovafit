export type Period = 'week' | 'month';
export const PERIOD_COOKIE = 'ct-admin-period';
export const PERIODS: ReadonlyArray<{ value: Period; label: string }> = [{ value: 'week', label: 'This week' }, { value: 'month', label: 'This month' }];
export const parsePeriod = (value: string | undefined): Period => (value === 'month' ? 'month' : 'week');
