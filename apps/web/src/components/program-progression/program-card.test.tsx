import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProgramRun } from '@caltracker/shared';
import { ProgramProgressionCard } from './program-card';

const run: ProgramRun = { programName: 'Lower', startDate: '2026-11-30', weeks: 12, endDate: null, cancelledOn: null };

describe('ProgramProgressionCard', () => {
  it('shows the ring numbers and opens the full page', () => {
    const html = renderToStaticMarkup(<ProgramProgressionCard clientId="c1" runs={[run]} today="2026-12-11" />);
    expect(html).toContain('Program progression');
    expect(html).toContain('2 / 12');
    expect(html).toContain('12-week program');
    expect(html).toContain('Week 2 of 12');
    expect(html).toContain('17%');
    expect(html).toContain('href="/clients/c1/progression"');
  });

  it('says so, with no link, when no program is running', () => {
    const html = renderToStaticMarkup(<ProgramProgressionCard clientId="c1" runs={[run]} today="2025-01-01" />);
    expect(html).toContain('No program running.');
    expect(html).not.toContain('/progression');
  });
});
