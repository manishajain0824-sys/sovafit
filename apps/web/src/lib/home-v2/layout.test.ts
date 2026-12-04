import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  SECTION_KEYS,
  customRangeError,
  layoutRow,
  moveSection,
  periodLabel,
  periodRange,
  resolveLayout,
  type LayoutRow,
} from './layout';

describe('resolveLayout', () => {
  it('gives the default layout when the coach never saved one', () => {
    expect(resolveLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(DEFAULT_LAYOUT.order).toEqual(['search', 'quick', 'assess', 'overview', 'upcoming', 'attention', 'activity', 'pinned']);
  });

  it('keeps the saved order, drops unknown and repeated keys, and adds missing ones in their default place', () => {
    const l = resolveLayout({
      section_order: ['pinned', 'future_thing', 'search', 'pinned', 'overview'],
      hidden: ['activity', 'nope', 'search'],
      collapsed: ['upcoming', 'search'],
      period: '30d',
      period_from: null,
      period_to: null,
    });
    // quick + assess follow search, upcoming/attention/activity follow overview: every section exactly once.
    expect(l.order).toEqual(['pinned', 'search', 'quick', 'assess', 'overview', 'upcoming', 'attention', 'activity']);
    expect([...l.order].sort()).toEqual([...SECTION_KEYS].sort());
    // Search is never hidden or collapsed.
    expect(l.hidden).toEqual(['activity']);
    expect(l.collapsed).toEqual(['upcoming']);
    expect(l.period).toEqual({ kind: '30d' });
  });

  it('opens Quick actions and Run an assessment even when an older layout saved them collapsed (no control to reopen them)', () => {
    const l = resolveLayout({ section_order: [], hidden: [], collapsed: ['quick', 'assess', 'pinned', 'upcoming'], period: '7d', period_from: null, period_to: null });
    expect(l.collapsed).toEqual(['pinned', 'upcoming']);
    // Hiding them in Edit Home still works.
    expect(resolveLayout({ section_order: [], hidden: ['quick', 'assess'], collapsed: [], period: '7d', period_from: null, period_to: null }).hidden).toEqual(['quick', 'assess']);
  });

  it('reads a custom period, and falls back to 7 days when it is broken', () => {
    const row: LayoutRow = { section_order: [], hidden: [], collapsed: [], period: 'custom', period_from: '2026-11-01', period_to: '2026-11-30' };
    expect(resolveLayout(row).period).toEqual({ kind: 'custom', from: '2026-11-01', to: '2026-11-30' });
    expect(resolveLayout({ ...row, period_to: null }).period).toEqual({ kind: '7d' });
    // A choice a newer release might add.
    expect(resolveLayout({ ...row, period: 'year' as LayoutRow['period'] }).period).toEqual({ kind: '7d' });
  });

  it('round-trips through layoutRow', () => {
    const l = { ...DEFAULT_LAYOUT, hidden: ['pinned' as const], period: { kind: 'custom' as const, from: '2026-11-01', to: '2026-11-30' } };
    const row = layoutRow(l);
    expect(row).toEqual({
      section_order: DEFAULT_LAYOUT.order,
      hidden: ['pinned'],
      collapsed: [],
      period: 'custom',
      period_from: '2026-11-01',
      period_to: '2026-11-30',
    });
    expect(resolveLayout(row)).toEqual(l);
  });
});

describe('moveSection', () => {
  const order = DEFAULT_LAYOUT.order;
  it('moves a section up or down by one, or to a place', () => {
    expect(moveSection(order, 'quick', -1).slice(0, 2)).toEqual(['quick', 'search']);
    expect(moveSection(order, 'pinned', -1).slice(-2)).toEqual(['pinned', 'activity']);
    expect(moveSection(order, 'search', { to: 7 }).at(-1)).toBe('search');
  });
  it('stays put at either end and never loses a section', () => {
    expect(moveSection(order, 'search', -1)).toEqual(order);
    expect(moveSection(order, 'pinned', 1)).toEqual(order);
    expect(moveSection(order, 'quick', { to: 99 })).toHaveLength(order.length);
  });
});

describe('periods', () => {
  it('Last 7 / 30 days end today', () => {
    expect(periodRange({ kind: '7d' }, '2026-12-03')).toEqual({ from: '2026-11-27', to: '2026-12-03' });
    expect(periodRange({ kind: '30d' }, '2026-12-03')).toEqual({ from: '2026-11-04', to: '2026-12-03' });
    expect(periodRange({ kind: 'custom', from: '2026-11-01', to: '2026-11-30' }, '2026-12-03')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
  it('labels', () => {
    expect(periodLabel({ kind: '7d' })).toBe('Last 7 days');
    expect(periodLabel({ kind: '30d' })).toBe('Last 30 days');
    expect(periodLabel({ kind: 'custom', from: '2026-11-01', to: '2026-11-30' })).toBe('1 Nov – 30 Nov');
    expect(periodLabel({ kind: 'custom', from: '2025-12-20', to: '2026-01-05' })).toBe('20 Dec 2025 – 5 Jan 2026');
  });
  it('a custom range must be in order and at most 366 days', () => {
    expect(customRangeError('2026-11-01', '2026-11-30')).toBeNull();
    expect(customRangeError('2026-11-30', '2026-11-01')).toBe('home_period_reversed');
    expect(customRangeError('2025-11-01', '2026-11-02')).toBe('home_period_too_long');
    expect(customRangeError('2025-11-02', '2026-11-02')).toBeNull();
    expect(customRangeError('', '2026-11-02')).toBe('home_period_dates');
  });
});
