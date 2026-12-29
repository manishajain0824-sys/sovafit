// @vitest-environment jsdom
import { act as reactAct } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
const menu = () => host.querySelector('[role="group"][aria-label="More"]');
const ROWS = ['Pick one', 'Section', 'Reorder'];
const item = (title: string) => [...menu()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.startsWith(title))!;
const items = () => ROWS.map(item);
const typeButton = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Add a section"] button')].find((b) => b.textContent === label)!;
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
    expect(button().getAttribute('aria-haspopup')).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(menu()).toBeNull();
    click(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(menu()!.querySelector('[role="menu"], [role="menuitem"]')).toBeNull();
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
    expect(document.activeElement).toBe(button());
    click(button());
    click(item('Reorder'));
    expect(calls).toEqual(['pick', 'reorder']);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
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
    const group = panel.querySelector('[role="group"][aria-label="Add a section"]')!;
    expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Warm-Up', 'Mobility', 'Custom…', 'Edit list…']);
    click(typeButton('Mobility'));
    expect(calls).toEqual(['section:Mobility']);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('Edit list closes the menu, then opens its window', () => {
    mount();
    click(button());
    click(item('Section'));
    click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Edit list…')!);
    expect(menu()).toBeNull();
    expect(host.querySelector('[data-testid="types-dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('follows the workout while open: rows turn off and on, and focus is not left on a row that turned off', () => {
    mount();
    click(button());
    act(() => item('Reorder').focus());
    mount({ canReorder: false });
    expect(item('Reorder').disabled).toBe(true);
    expect(document.activeElement).toBe(item('Pick one'));
    mount({ canReorder: false, full: true });
    expect(items().map((b) => b.disabled)).toEqual([true, false, true]);
    expect(document.activeElement).toBe(item('Section'));
    mount({ canReorder: true, full: false });
    expect(items().map((b) => b.disabled)).toEqual([false, false, false]);
    expect(document.activeElement).toBe(item('Section'));
  });

  it('leaves focus alone on a row that stays on when another turns off', () => {
    mount();
    click(button());
    act(() => item('Section').focus());
    mount({ full: true });
    expect(item('Pick one').disabled).toBe(true);
    expect(document.activeElement).toBe(item('Section'));
  });

  describe('the Custom box', () => {
    const open = () => {
      mount();
      click(button());
      click(item('Section'));
      click(typeButton('Custom…'));
    };
    const box = () => host.querySelector<HTMLInputElement>('input[aria-label="Custom section name"]')!;
    const type = (v: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), v);
        box().dispatchEvent(new Event('input', { bubbles: true }));
      });
    const addButton = () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Add section')!;
    const submit = () => act(() => box().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

    it('takes focus; a typed name is added with Enter (submit), and the menu closes', () => {
      open();
      expect(document.activeElement).toBe(box());
      type('Finisher');
      submit();
      expect(calls).toEqual(['section:Finisher']);
      expect(menu()).toBeNull();
    });

    it('refuses an empty or blank name: Add section is off and Enter adds nothing', () => {
      open();
      expect(addButton().disabled).toBe(true);
      submit();
      type('   ');
      expect(addButton().disabled).toBe(true);
      submit();
      expect(calls).toEqual([]);
      expect(menu()).not.toBeNull();
      type('Core');
      expect(addButton().disabled).toBe(false);
    });

    it('Escape in the box goes back to the list (menu stays); Escape again closes the menu', () => {
      open();
      type('Fin');
      key(box(), 'Escape');
      expect(menu()).not.toBeNull();
      expect(box()).toBeNull();
      expect(typeButton('Custom…')).toBeDefined();
      expect(document.activeElement).toBe(typeButton('Custom…'));
      click(typeButton('Custom…'));
      expect(box().value).toBe('');
      key(box(), 'Escape');
      key(document.activeElement!, 'Escape');
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(button());
      expect(calls).toEqual([]);
    });

    it('arrow keys inside the box stay in the box (they are for the cursor)', () => {
      open();
      key(box(), 'ArrowDown');
      expect(document.activeElement).toBe(box());
    });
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
    key(typeButton('Mobility'), 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  // Safari (iPad and Mac) never focuses a tapped button: focus goes to the nearest focusable element around it (the
  // page's <main tabindex="-1">), or nowhere, before the click. Neither may close the menu (live bug, 29 Dec).
  it.each(['nowhere', 'the focusable page around it'])('stays open for the tap when the focused row blurs to %s', (to) => {
    host.tabIndex = -1;
    mount();
    click(button());
    act(() => document.activeElement!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to === 'nowhere' ? null : host })));
    expect(menu()).not.toBeNull();
    click(item('Reorder'));
    expect(calls).toEqual(['reorder']);
  });

  it('tabbing out to another control closes it', () => {
    const other = document.createElement('button');
    host.after(other);
    mount();
    click(button());
    act(() => other.focus());
    expect(menu()).toBeNull();
    other.remove();
  });

  it('a tap outside closes it; a tap inside does not', () => {
    mount();
    click(button());
    act(() => menu()!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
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

describe('the look of the More menu (as drawn)', () => {
  const css = readFileSync(join(process.cwd(), 'src/components/workout-builder/builder.module.css'), 'utf8');
  const rule = (sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.[\\\]()]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';

  it('Pick one is a list with a tick, not a circle with a tick', () => {
    const html = renderToStaticMarkup(<MoreRowBody id="pickOne" />);
    expect(html).not.toContain('<circle');
    expect(html).toContain('M4 7h10M4 12h10M4 17h6M16 16l2 2 4-5');
  });

  it('the round button has the card fill, an outline and bold dots', () => {
    const r = rule('.moreMenuButton');
    expect(r).toContain('background: var(--ct-card)');
    expect(r).toContain('solid var(--ct-primary)');
    expect(rule('.moreMenuButton svg')).toContain('stroke-width: 4');
  });

  it('the phone rows are plain with hairlines between them, no boxes', () => {
    const r = rule('.moreRow');
    expect(r).not.toMatch(/border-radius|background: var\(--ct-surface\)/);
    expect(r).toContain('border: 0');
    expect(r).toContain('border-top: 1px solid var(--ct-divider)');
    expect(r).toContain('min-height: var(--ct-tap-min)');
  });

  it('row icons use the accent text colour, grey when the row is off', () => {
    expect(rule('.moreMenuRow svg, .moreRow svg')).toContain('color: var(--ct-accent-text)');
    expect(rule('.moreMenuRow:disabled svg, .moreRow:disabled svg')).toContain('color: var(--ct-text2)');
  });

  it('the open panel and the phone sheet have the thin accent outline', () => {
    expect(rule('.moreMenu')).toContain('border: 1px solid var(--ct-hero-border)');
    expect(rule('.sheet:has(.moreSheetTitle)')).toContain('border-top: 1px solid var(--ct-hero-border)');
  });

  it("the phone bar's More button has the card fill and bold dots", () => {
    expect(rule('.moreButtonBig')).toContain('background: var(--ct-card)');
    expect(rule('.moreButtonBig svg')).toContain('stroke-width: 4');
  });

  it('a turned-off row is dimmed and not-allowed', () => {
    expect(rule('.moreRow:disabled')).toContain('opacity: 0.6');
    expect(rule('.moreMenuRow:disabled')).toContain('opacity: 0.6');
  });
});
