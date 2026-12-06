import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { handBackBannerText, requestedAtOf, showHandBackBanner } from './hand-back-request-model';

vi.mock('../../../../messages/use-realtime', () => ({
  useBrowserSupabase: () => ({}),
  useChanges: () => undefined,
  useOnWake: () => undefined,
}));

describe('hand back request banner model', () => {
  it('shows an ask until that ask is dismissed; a newer ask shows again', () => {
    expect(showHandBackBanner(null, null, true)).toBe(false);
    expect(showHandBackBanner('2026-12-05T10:00:00Z', null, true)).toBe(true);
    expect(showHandBackBanner('2026-12-05T10:00:00Z', '2026-12-05T10:00:00Z', true)).toBe(false);
    expect(showHandBackBanner('2026-12-05T10:02:30Z', '2026-12-05T10:00:00Z', true)).toBe(true);
  });
  it('never shows on a session that is finished or being handed back', () => {
    expect(showHandBackBanner('2026-12-05T10:00:00Z', null, false)).toBe(false);
  });
  it('reads the column as given, null when cleared or unreadable', () => {
    expect(requestedAtOf('2026-12-05T10:00:00+00:00')).toBe('2026-12-05T10:00:00+00:00');
    expect(requestedAtOf(null)).toBeNull();
    expect(requestedAtOf(undefined)).toBeNull();
    expect(requestedAtOf('nope')).toBeNull();
  });
  it('says who asked', () => {
    expect(handBackBannerText('Parv')).toBe('Parv asked to log on their phone');
    expect(handBackBannerText(' ')).toBe('Your client asked to log on their phone');
  });
});

describe('HandBackRequest', () => {
  it('renders nothing until an ask arrives', async () => {
    const { HandBackRequest } = await import('./hand-back-request');
    expect(renderToStaticMarkup(<HandBackRequest logId="l1" clientFirstName="Parv" active busy={false} onHandBack={() => undefined} />)).toBe('');
  });
});
