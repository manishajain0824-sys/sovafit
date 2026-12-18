import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { UpcomingRow } from '@/lib/home-v2/upcoming';
import { UpcomingList } from './sections';

const row: UpcomingRow = {
  workoutId: 'w1',
  clientId: 'c1',
  clientName: 'Ana Ruiz',
  name: 'Leg day',
  swappedFrom: null,
  date: '2026-12-09',
  dayLabel: 'Tomorrow',
  exercises: 7,
  lastMinutes: null,
  next: true,
  done: false,
  status: { kind: 'not_started' },
};

describe('UpcomingList', () => {
  it('each row opens its workout (#5)', () => {
    const html = renderToStaticMarkup(<UpcomingList rows={[row]} today={new Map()} coachId="coach" liveByClient={new Map()} />);
    expect(html).toContain('href="/clients/c1/workouts/w1"');
    expect(html).toMatch(/<a [^>]*href="\/clients\/c1\/workouts\/w1"[^>]*>.*Ana Ruiz.*Leg day · 7 exercises.*<\/a>/);
  });

  it('shows a quiet placeholder, not the empty message, while rows are still loading', () => {
    const html = renderToStaticMarkup(<UpcomingList rows={null} today={new Map()} coachId="coach" liveByClient={new Map()} />);
    expect(html).not.toContain('No workouts planned');
    expect(html).toContain('aria-busy="true"');
  });
});
