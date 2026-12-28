// @vitest-environment jsdom
import { act as reactAct } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SectionType } from '@caltracker/shared';

vi.mock('@/app/(coach)/workouts/section-types-actions', () => ({
  loadSectionTypes: () => Promise.resolve([]),
  saveSectionTypes: () => Promise.resolve({ ok: true, types: [] }),
}));
vi.mock('@/lib/open-layer', () => ({ openLayer: () => {}, useBackLayer: () => {} }));
vi.mock('./section-types-dialog', () => ({ SectionTypesDialog: () => <div data-testid="types-dialog" /> }));

import { BuilderMoreMenu, MORE_ROWS, MoreRowBody } from './builder-more-menu';

// Sync wrapper: act() returns a thenable, and everything here is flushed synchronously.
const act = (fn: () => void) => {
  void reactAct(fn);
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const types: SectionType[] = [
  { name: 'Warm-Up', shown: true },
  { name: 'Mobility', shown: true },
];

let host: HTMLDivElement;
let root: Root;
const calls: string[] = [];

function mount(over: Partial<{ full: boolean; sectionsFull: boolean; canReorder: boolean }> = {}) {
  act(() => {
    root.render(
      <BuilderMoreMenu
        full={over.full ?? false}
        sectionsFull={over.sectionsFull ?? false}
        canReorder={over.canReorder ?? true}
        types={types}
        onPickOne={() => calls.push('pick')}
        onReorder={() => calls.push('reorder')}
        onAddSection={(n) => calls.push(`section:${n}`)}
      />,
    );
  });
}
const button = () => host.querySelector<HTMLButtonElement>('button[aria-label="More"]')!;
const menu = () => host.querySelector('[role="menu"]');
const items = () => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
const item = (title: string) => items().find((b) => b.textContent?.startsWith(title))!;
const click = (el: Element) => act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const key = (el: Element, k: string) => act(() => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })));

beforeEach(() => {
  calls.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the builder More menu (computer and iPad)', () => {
  it('has a closed round "More" button, then lists Pick one, Section, Reorder with a subtitle each', () => {
    mount();
    expect(button().getAttribute('aria-haspopup')).toBe('menu');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(menu()).toBeNull();
    click(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(items().map((b) => b.querySelector('strong')?.textContent)).toEqual(['Pick one', 'Section', 'Reorder']);
    expect(items().map((b) => b.querySelector('span span')?.textContent)).toEqual([
      'Client picks one of a few exercises',
      'A heading, like Warm-up',
      'Change the order',
    ]);
    expect(host.textContent).not.toMatch(/AMRAP/i);
  });

  it('Pick one and Reorder run their action and close the menu', () => {
    mount();
    click(button());
    click(item('Pick one'));
    expect(calls).toEqual(['pick']);
    expect(menu()).toBeNull();
    click(button());
    click(item('Reorder'));
    expect(calls).toEqual(['pick', 'reorder']);
    expect(menu()).toBeNull();
  });

  it('turns rows off: Pick one when full, Reorder with fewer than 2 items, Section at its limit', () => {
    mount({ full: true, canReorder: false, sectionsFull: true });
    click(button());
    expect(items().map((b) => b.disabled)).toEqual([true, true, true]);
    click(item('Pick one'));
    click(item('Reorder'));
    expect(calls).toEqual([]);
  });

  it('turns off one row at a time', () => {
    mount({ full: true });
    click(button());
    expect(items().map((b) => b.disabled)).toEqual([true, false, false]);
  });

  it('Section opens the type list in the same panel, then adds a type and closes', () => {
    mount();
    click(button());
    click(item('Section'));
    const panel = menu()!;
    const group = panel.querySelector('[role="group"]')!;
    expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Warm-Up', 'Mobility', 'Custom…', 'Edit list…']);
    click([...group.querySelectorAll('button')].find((b) => b.textContent === 'Mobility')!);
    expect(calls).toEqual(['section:Mobility']);
    expect(menu()).toBeNull();
  });

  it('Edit list closes the menu, then opens its window', () => {
    mount();
    click(button());
    click(item('Section'));
    click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Edit list…')!);
    expect(menu()).toBeNull();
    expect(host.querySelector('[data-testid="types-dialog"]')).not.toBeNull();
  });

  it('puts focus on the first row, moves with the arrows and wraps', () => {
    mount();
    click(button());
    expect(document.activeElement).toBe(items()[0]);
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items()[1]);
    key(document.activeElement!, 'ArrowUp');
    key(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(items()[2]);
  });

  it('skips a turned-off row when moving and when opening', () => {
    mount({ full: true });
    click(button());
    expect(document.activeElement).toBe(item('Section'));
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(item('Reorder'));
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(item('Section'));
  });

  it('Escape closes the menu and returns focus to the button', () => {
    mount();
    click(button());
    key(document.activeElement!, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('Escape inside the Section list closes the whole menu and returns focus too', () => {
    mount();
    click(button());
    click(item('Section'));
    key(host.querySelector('[role="group"] button')!, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('a tap outside closes it; a tap inside does not', () => {
    mount();
    click(button());
    act(() => host.querySelector('[role="menu"]')!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(menu()).not.toBeNull();
    act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(menu()).toBeNull();
  });

  it('the button toggles it', () => {
    mount();
    click(button());
    click(button());
    expect(menu()).toBeNull();
  });
});

describe('the rows the phone sheet shares', () => {
  it('lists the same three rows, in the same order and words', () => {
    expect(MORE_ROWS.map((r) => [r.title, r.subtitle])).toEqual([
      ['Pick one', 'Client picks one of a few exercises'],
      ['Section', 'A heading, like Warm-up'],
      ['Reorder', 'Change the order'],
    ]);
    const html = renderToStaticMarkup(<MoreRowBody id="reorder" />);
    expect(html).toContain('<strong>Reorder</strong>');
    expect(html).toContain('Change the order');
  });
});
