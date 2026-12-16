import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ReorderEntry } from '@caltracker/shared';
import { ReorderDialog, type ReorderItem, type ReorderMode } from './reorder-dialog';

const blocks = new Map<string, ReorderItem>([
  ['b1', { id: 'b1', kind: 'straight', tag: null, names: ['Hip CARS'] }],
  ['b2', { id: 'b2', kind: 'superset', tag: 'Superset', names: ['DNS Star', 'Copenhagen Plank'] }],
  ['b3', { id: 'b3', kind: 'straight', tag: null, names: ['Hyperextensions'] }],
  ['b4', { id: 'b4', kind: 'straight', tag: null, names: ['Back Squat'] }],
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
  { kind: 'block', id: 'b4' },
];

const render = (initialMode?: ReorderMode, list: ReorderEntry[] = entries, secs = sections) =>
  renderToStaticMarkup(
    <ReorderDialog initial={list} blocks={blocks} sections={secs} initialMode={initialMode} onDone={() => {}} onClose={() => {}} />,
  );
/** The <button> with this name, as markup. */
const button = (html: string, name: string) => new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`).exec(html)?.[0] ?? '';
/** The <li> row for this id, as markup up to its end. */
const row = (html: string, id: string) => new RegExp(`<li[^>]*data-id="${id}"[\\s\\S]*?</li>`).exec(html)?.[0] ?? '';

describe('Reorder', () => {
  it('is titled "Reorder", with section headings as rows in the one list', () => {
    const html = render();
    expect(html).toContain('>Reorder</h2>');
    expect(html.match(/<ol/g)).toHaveLength(1);
    expect(html.match(/data-kind="section"/g)).toHaveLength(2);
    expect(html.match(/data-kind="block"/g)).toHaveLength(4);
    // In list order: the unsectioned exercise, then each heading over its exercises.
    const order = [...html.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['b1', 's1', 'b2', 's2', 'b3', 'b4']);
  });

  it('offers a clear choice: whole sections (the default with 2+ sections) or single exercises', () => {
    const html = render();
    expect(html).toMatch(/role="radiogroup"[^>]*aria-label="Move"/);
    expect(html).toMatch(/<button[^>]*role="radio"[^>]*aria-checked="true"[^>]*>Whole sections<\/button>/);
    expect(html).toMatch(/<button[^>]*role="radio"[^>]*aria-checked="false"[^>]*>Single exercises<\/button>/);
    expect(html).toContain('Drag a section: its exercises move with it.');
  });

  it('whole sections: a heading moves with its exercises, which sit inside it with no handle or arrows', () => {
    const html = render('sections');
    expect(button(html, 'Move section Warm-Up and its 2 exercises up')).toContain('disabled');
    expect(button(html, 'Move section Warm-Up and its 2 exercises down')).not.toContain('disabled');
    expect(button(html, 'Move section Main and its 2 exercises up')).not.toContain('disabled');
    // Its exercises are shown as part of it, not as rows of their own to move.
    expect(row(html, 'b3')).toContain('data-member');
    expect(row(html, 'b3')).not.toContain('<button');
    expect(row(html, 'b3')).not.toContain('⠿');
    // An exercise with no section isn't part of any: it stays put in this mode.
    expect(row(html, 'b1')).not.toContain('data-member');
    expect(row(html, 'b1')).not.toContain('<button');
  });

  it('single exercises: each exercise moves on its own (past headings into other sections); headings stay put', () => {
    const html = render('exercises');
    expect(html).toContain('Drag an exercise: past a heading it joins that section.');
    expect(row(html, 's1')).not.toContain('<button');
    expect(row(html, 's1')).not.toContain('⠿');
    // The very first row can't go up; the last can't go down.
    expect(button(html, 'Move Hip CARS up')).toContain('disabled');
    expect(button(html, 'Move Hip CARS down')).not.toContain('disabled');
    expect(button(html, 'Move Back Squat down')).toContain('disabled');
    // An exercise at the top of a section can still go up, out of it.
    expect(button(html, 'Move Superset: DNS Star, Copenhagen Plank up')).not.toContain('disabled');
    expect(row(html, 'b3')).not.toContain('data-member');
  });

  it('only the picked choice is a tab stop (so focus never opens on the other one)', () => {
    const html = render('exercises');
    expect(html).toMatch(/<button[^>]*role="radio"[^>]*aria-checked="false"[^>]*tabindex="-1"[^>]*>Whole sections/);
    expect(html).toMatch(/<button[^>]*role="radio"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*>Single exercises/);
  });

  it('a section with no exercises yet says so (not "0 exercises move with it")', () => {
    const list: ReorderEntry[] = [...entries, { kind: 'section', id: 's3' }];
    const html = render('sections', list, [...sections, { id: 's3', name: 'Finisher' }]);
    expect(row(html, 's3')).toContain('No exercises yet');
    expect(html).not.toContain('0 exercises');
    expect(button(html, 'Move section Finisher up')).not.toContain('disabled');
  });

  it('with fewer than 2 sections there is nothing to choose: exercises only', () => {
    const list: ReorderEntry[] = [{ kind: 'section', id: 's1' }, { kind: 'block', id: 'b1' }, { kind: 'block', id: 'b3' }];
    const html = render(undefined, list, [sections[0]!]);
    expect(html).not.toContain('role="radiogroup"');
    expect(button(html, 'Move Hip CARS down')).not.toContain('disabled');
  });

  it('shows the builder’s badges: steps 1, 2… and a superset’s exercises on their colours', () => {
    const html = render();
    expect(html.match(/data-tone="exercise\d"/g)).toEqual(['data-tone="exercise1"', 'data-tone="exercise2"']);
  });
});
