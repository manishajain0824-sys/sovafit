import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ReorderEntry } from '@caltracker/shared';
import { ReorderDialog, type ReorderItem } from './reorder-dialog';

const blocks = new Map<string, ReorderItem>([
  ['b1', { id: 'b1', kind: 'straight', tag: null, names: ['Hip CARS'] }],
  ['b2', { id: 'b2', kind: 'superset', tag: 'Superset', names: ['DNS Star', 'Copenhagen Plank'] }],
  ['b3', { id: 'b3', kind: 'straight', tag: null, names: ['Hyperextensions'] }],
]);
const sections = [
  { id: 's1', name: 'Warm-Up' },
  { id: 's2', name: 'Main' },
];
const entries: ReorderEntry[] = [
  { kind: 'block', id: 'b1' },
  { kind: 'section', id: 's1' },
  { kind: 'block', id: 'b2' },
  { kind: 'section', id: 's2' },
  { kind: 'block', id: 'b3' },
];

const render = () =>
  renderToStaticMarkup(<ReorderDialog initial={entries} blocks={blocks} sections={sections} onDone={() => {}} onClose={() => {}} />);
/** The <button> with this name, as markup. */
const button = (html: string, name: string) => new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`).exec(html)?.[0] ?? '';

describe('Reorder', () => {
  it('is titled "Reorder", with section headings as rows in the one list', () => {
    const html = render();
    expect(html).toContain('>Reorder</h2>');
    expect(html).toContain('Drag exercises or whole sections.');
    expect(html.match(/<ol/g)).toHaveLength(1);
    expect(html.match(/data-kind="section"/g)).toHaveLength(2);
    expect(html.match(/data-kind="block"/g)).toHaveLength(3);
    // In list order: the unsectioned exercise, then each heading over its exercises.
    const order = [...html.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['b1', 's1', 'b2', 's2', 'b3']);
  });

  it('gives headings and exercises ↑ / ↓, off only where nothing can move', () => {
    const html = render();
    // The very first row can't go up; the last can't go down.
    expect(button(html, 'Move Hip CARS up')).toContain('disabled');
    expect(button(html, 'Move Hip CARS down')).not.toContain('disabled');
    expect(button(html, 'Move Hyperextensions down')).toContain('disabled');
    // An exercise at the top of a section can still go up, out of it.
    expect(button(html, 'Move Superset: DNS Star, Copenhagen Plank up')).not.toContain('disabled');
    // The first section can't go up; the last can't go down.
    expect(button(html, 'Move section Warm-Up up')).toContain('disabled');
    expect(button(html, 'Move section Warm-Up down')).not.toContain('disabled');
    expect(button(html, 'Move section Main up')).not.toContain('disabled');
    expect(button(html, 'Move section Main down')).toContain('disabled');
  });

  it('shows the builder’s badges: steps 1, 2… and a superset’s exercises on their colours', () => {
    const html = render();
    expect(html.match(/data-tone="exercise\d"/g)).toEqual(['data-tone="exercise1"', 'data-tone="exercise2"']);
  });
});
