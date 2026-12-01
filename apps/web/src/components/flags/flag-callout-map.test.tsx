import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { flagPins, type ClientFlag } from '@caltracker/shared';
import { FlagCalloutMap, calloutLayoutFor } from './flag-callout-map';

const flag = (id: string, region: ClientFlag['region'], side: ClientFlag['side'], type: ClientFlag['type']): ClientFlag => ({
  id, region, side, type, since: '2026-11-20', note: '', status: 'open', resolvedOn: null, createdAt: '2026-11-20T10:00:00Z',
});
/** The labels of the "beside" layout (one figure a row); the "outside" layout repeats them for a wide card. */
const labels = (html: string) => [...(html.split('data-mode="outside"')[0] ?? '').matchAll(/data-testid="flag-callout" title="([^"]+)"/g)].map((m) => m[1]);

describe('FlagCalloutMap', () => {
  it('labels each flag once beside the figure, on its side, with a leader, and keeps the numbered pins', () => {
    const pins = flagPins([flag('a', 'shoulders', 'R', 'pain'), flag('b', 'knee', 'L', 'pain')], 'front');
    const html = renderToStaticMarkup(<FlagCalloutMap outward="left" view="front" pins={pins} label="Front of body" />);
    // Front view: the client's right is on the viewer's left.
    // "1 R shoulder · Pain": number, side letter, body part (the only part that may shorten), type.
    expect(html).toMatch(/data-side="left"[^>]*title="1\. Right shoulder · Pain"[^>]*><b[^>]*>1<\/b><span[^>]*>R<\/span><span[^>]*>shoulder<\/span><span[^>]*>· Pain<\/span>/);
    expect(html).toMatch(/data-side="right"[^>]*title="2\. Left knee · Pain"/);
    // Two layouts (beside, outside), two leaders each.
    expect(html.match(/<polyline/g)).toHaveLength(4);
    expect(html).toMatch(/data-mode="outside".*data-side="left".*data-side="left"/);
    expect(html).toContain('data-pin="1"');
    // For the eye only: the map's button carries the words for screen readers.
    expect(html.match(/aria-hidden="true" style="top:/g)).toHaveLength(4);
  });

  it('gives a Both flag one label, and skips flags labelled on the other view', () => {
    const both = flagPins([flag('k', 'knee', 'both', 'pain')], 'front');
    expect(labels(renderToStaticMarkup(<FlagCalloutMap outward="left" view="front" pins={both} label="Front" />))).toEqual(['1. Both knees · Pain']);
    expect(labels(renderToStaticMarkup(<FlagCalloutMap outward="left" view="front" pins={both} skip={new Set(['k'])} label="Front" />))).toEqual([]);
  });

  it('keeps a long name to one line with the whole name as its tooltip', () => {
    const pins = flagPins([flag('g', 'glute_medius', 'both', 'limitation')], 'back');
    const html = renderToStaticMarkup(<FlagCalloutMap outward="left" view="back" pins={pins} label="Back" />);
    expect(labels(html)).toEqual(['1. Both glute medius · Limitation']);
  });

  it('draws compact pins, nudged apart so the neck and a shoulder never overlap', () => {
    const pins = flagPins([flag('s', 'shoulders', 'R', 'pain'), flag('n', 'neck', 'centre', 'injury')], 'front');
    const html = renderToStaticMarkup(<FlagCalloutMap outward="left" view="front" pins={pins} label="Front" />);
    // Rings of 12 px (21.8 drawing units on a 110 px figure), at least 27 px (49 units) apart: they don't touch.
    const at = [...html.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="21\.8[^"]*"/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    expect(at).toHaveLength(2);
    expect(Math.hypot(at[0]![0] - at[1]![0], at[0]![1] - at[1]![1])).toBeGreaterThanOrEqual(49);
  });

  it('is just the small map when nothing is flagged', () => {
    const html = renderToStaticMarkup(<FlagCalloutMap outward="left" view="back" pins={[]} label="Back of body" />);
    expect(html).not.toContain('data-callouts');
    expect(html).not.toContain('flag-callout');
  });
});

describe('calloutLayoutFor: labels beside the figures only when every one fits whole', () => {
  it('uses the key when the widest label would be cut, and side by side when there is room', () => {
    // "3 Lower back · Limitation" is about 140 px: a 406 px card body (the 438 px Limitations card) can't fit it beside.
    expect(calloutLayoutFor(406, 140)).toBe('key');
    expect(calloutLayoutFor(406, 110)).toBe('beside');
    expect(calloutLayoutFor(612, 140)).toBe('outside');
    expect(calloutLayoutFor(320, 90)).toBe('key');
    expect(calloutLayoutFor(900, 0)).toBe('key');
  });
});
