import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { inbodyRoster } from '@caltracker/shared';
import { RosterValue } from './inbody-list';

const [row] = inbodyRoster(
  [{ id: 'a', firstName: 'Client', lastName: 'A' }],
  [
    { clientId: 'a', measuredOn: '2026-12-03', createdAt: '2026-12-03T09:00:00Z', values: { weight_kg: 82.7, body_fat_pct: 18.9, smm_kg: 38.1 } },
    { clientId: 'a', measuredOn: '2026-11-05', createdAt: '2026-11-05T09:00:00Z', values: { weight_kg: 82.4, body_fat_pct: 20, smm_kg: 37.6 } },
  ],
  '2026-12-08',
);

describe('RosterValue', () => {
  it('shows mass in the coach’s units with the change since the scan before', () => {
    const lb = renderToStaticMarkup(<RosterValue row={row!} metric="weight_kg" units="lb" />);
    expect(lb).toContain('182.3 lb');
    expect(lb).toContain('+0.6');
    expect(renderToStaticMarkup(<RosterValue row={row!} metric="weight_kg" units="kg" />)).toContain('82.7 kg');
  });

  it('marks a right-way change good and leaves weight neutral', () => {
    expect(renderToStaticMarkup(<RosterValue row={row!} metric="body_fat_pct" units="kg" />)).toMatch(/class="[^"]*good[^"]*">−1.1</);
    expect(renderToStaticMarkup(<RosterValue row={row!} metric="weight_kg" units="kg" />)).toMatch(/class="[^"]*neutral[^"]*">\+0.3</);
  });

  it('shows a dash for a measure the latest scan doesn’t have', () => {
    expect(renderToStaticMarkup(<RosterValue row={row!} metric="visceral_fat" units="kg" />)).toContain('–');
  });
});
