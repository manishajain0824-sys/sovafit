import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { minimisedValue, ReminderView } from './flag-reminder';

vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({}) }));

const lines = [{ key: 'e:f', text: 'Barbell Squat works the same area as the open Left knee pain. Check it with Vera.' }];

describe('flag reminder', () => {
  it('keeps the client name and injury out of session replay', () => {
    const html = renderToStaticMarkup(<ReminderView lines={lines} small={false} onToggle={() => undefined} />);
    expect(html).toContain('Check it with Vera');
    expect(html).not.toContain('data-ph-safe');
  });

  it('shows no reminder text when minimised', () => {
    expect(renderToStaticMarkup(<ReminderView lines={lines} small onToggle={() => undefined} />)).not.toContain('Vera');
  });

  it('remembers which flags were hidden, in any order', () => {
    expect(minimisedValue([{ id: 'b' }, { id: 'a' }])).toBe(minimisedValue([{ id: 'a' }, { id: 'b' }]));
    expect(minimisedValue([{ id: 'a' }, { id: 'c' }])).not.toBe(minimisedValue([{ id: 'a' }]));
  });
});
