import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { flagPins, type ClientFlag } from '@caltracker/shared';
import { FlagCalloutMap } from './flag-callout-map';

const flag = (id: string, region: ClientFlag['region'], side: ClientFlag['side'], type: ClientFlag['type']): ClientFlag => ({
  id, region, side, type, since: '2026-11-20', note: '', status: 'open', resolvedOn: null, createdAt: '2026-11-20T10:00:00Z',
});
const labels = (html: string) => [...html.matchAll(/data-testid="flag-callout" title="([^"]+)"/g)].map((m) => m[1]);

describe('FlagCalloutMap', () => {
  it('labels each flag once beside the figure, on its side, with a leader, and keeps the numbered pins', () => {
    const pins = flagPins([flag('a', 'shoulders', 'R', 'pain'), flag('b', 'knee', 'L', 'pain')], 'front');
    const html = renderToStaticMarkup(<FlagCalloutMap view="front" pins={pins} label="Front of body" />);
    // Front view: the client's right is on the viewer's left.
    expect(html).toMatch(/data-side="left"[^>]*title="1\. Right shoulder · Pain"[^>]*>.*?<b[^>]*>1<\/b><span[^>]*>Right shoulder · Pain<\/span><span[^>]*>Shoulder · Pain<\/span>/);
    expect(html).toMatch(/data-side="right"[^>]*title="2\. Left knee · Pain"/);
    expect(html.match(/<polyline/g)).toHaveLength(2);
    expect(html).toContain('data-pin="1"');
    // For the eye only: the map's button carries the words for screen readers.
    expect(html.match(/aria-hidden="true" style="top:/g)).toHaveLength(2);
  });

  it('gives a Both flag one label, and skips flags labelled on the other view', () => {
    const both = flagPins([flag('k', 'knee', 'both', 'pain')], 'front');
    expect(labels(renderToStaticMarkup(<FlagCalloutMap view="front" pins={both} label="Front" />))).toEqual(['1. Both knees · Pain']);
    expect(labels(renderToStaticMarkup(<FlagCalloutMap view="front" pins={both} skip={new Set(['k'])} label="Front" />))).toEqual([]);
  });

  it('keeps a long name to one line with the whole name as its tooltip', () => {
    const pins = flagPins([flag('g', 'glute_medius', 'both', 'limitation')], 'back');
    const html = renderToStaticMarkup(<FlagCalloutMap view="back" pins={pins} label="Back" />);
    expect(labels(html)).toEqual(['1. Both glute medius · Limitation']);
  });

  it('nudges overlapping pins apart (the neck and a shoulder)', () => {
    const pins = flagPins([flag('s', 'shoulders', 'R', 'pain'), flag('n', 'neck', 'centre', 'injury')], 'front');
    const html = renderToStaticMarkup(<FlagCalloutMap view="front" pins={pins} label="Front" />);
    const at = [...html.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="16\.3[^"]*"/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    expect(at).toHaveLength(2);
    expect(Math.hypot(at[0]![0] - at[1]![0], at[0]![1] - at[1]![1])).toBeGreaterThan(54);
  });

  it('is just the small map when nothing is flagged', () => {
    const html = renderToStaticMarkup(<FlagCalloutMap view="back" pins={[]} label="Back of body" />);
    expect(html).not.toContain('data-callouts');
    expect(html).not.toContain('flag-callout');
  });
});
