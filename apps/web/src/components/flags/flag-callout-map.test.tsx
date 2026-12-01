import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { flagPins, type ClientFlag } from '@caltracker/shared';
import { FlagCalloutMap } from './flag-callout-map';

const flag = (id: string, region: ClientFlag['region'], side: ClientFlag['side'], type: ClientFlag['type']): ClientFlag => ({
  id, region, side, type, since: '2026-11-20', note: '', status: 'open', resolvedOn: null, createdAt: '2026-11-20T10:00:00Z',
});

describe('FlagCalloutMap', () => {
  it('labels each pin beside the figure, on its side, with a leader line, and keeps the numbered pins', () => {
    const pins = flagPins([flag('a', 'shoulders', 'R', 'pain'), flag('b', 'knee', 'L', 'pain')], 'front');
    const html = renderToStaticMarkup(<FlagCalloutMap view="front" pins={pins} label="Front of body" />);
    // Front view: the client's right is on the viewer's left.
    expect(html).toMatch(/data-side="left"[^>]*>.*?<b[^>]*>1<\/b> Right shoulder <span[^>]*>· Pain<\/span>/);
    expect(html).toMatch(/data-side="right"[^>]*>.*?<b[^>]*>2<\/b> Left knee <span[^>]*>· Pain<\/span>/);
    expect(html.match(/<path d="M[\d.]+,[\d.]+ L[\d.]+,[\d.]+"/g)).toHaveLength(2);
    expect(html).toContain('data-pin="1"');
    expect(html).toContain('data-callouts=""');
    // For the eye only: the map already carries the words for screen readers.
    expect(html.match(/data-testid="flag-callout" aria-hidden="true"/g)).toHaveLength(2);
  });

  it('is just the small map when nothing is flagged', () => {
    const html = renderToStaticMarkup(<FlagCalloutMap view="back" pins={[]} label="Back of body" />);
    expect(html).not.toContain('data-callouts');
    expect(html).not.toContain('flag-callout');
  });
});
