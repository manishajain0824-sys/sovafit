// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LAYOUT, type HomeLayout } from '@/lib/home-v2/layout';
import { EditHome } from './edit-home';
import { SectionCard } from './section-card';

// Home redesign (3 Dec 2026): Edit Home's keyboard reorder, the Shown switches, Reset, and a section's collapse chevron.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
    f();
    return 0;
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const rows = () => [...host.querySelectorAll<HTMLLIElement>('[data-edit-row]')].map((r) => r.dataset.editRow);
const handle = (title: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="Move ${title}"]`)!;
const key = (el: HTMLElement, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })));
const click = (el: HTMLElement) => act(() => el.click());
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;

function renderEdit(layout: HomeLayout = DEFAULT_LAYOUT) {
  const onDone = vi.fn();
  act(() => root.render(<EditHome layout={layout} onDone={onDone} saving={false} error={null} />));
  return onDone;
}

describe('EditHome', () => {
  it('moves a section with the keyboard: Space picks it up, arrows move it, Space drops it', () => {
    const onDone = renderEdit();
    const h = handle('Pinned forms');
    h.focus();
    key(h, ' ');
    expect(h.getAttribute('aria-pressed')).toBe('true');
    key(h, 'ArrowUp');
    key(h, 'ArrowUp');
    key(h, ' ');
    expect(rows()).toEqual(['search', 'quick', 'assess', 'overview', 'upcoming', 'pinned', 'attention', 'activity']);
    click(button('Done'));
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ order: rows() }));
  });

  it('Escape puts a picked-up section back', () => {
    renderEdit();
    const h = handle('Search');
    key(h, 'Enter');
    key(h, 'ArrowDown');
    expect(rows()[1]).toBe('search');
    key(h, 'Escape');
    expect(rows()[0]).toBe('search');
  });

  it('arrows do nothing until a section is picked up', () => {
    renderEdit();
    key(handle('Quick actions'), 'ArrowUp');
    expect(rows()).toEqual(DEFAULT_LAYOUT.order);
  });

  it('switches hide a section; Search has no switch; Reset puts everything back', () => {
    const onDone = renderEdit({ ...DEFAULT_LAYOUT, order: [...DEFAULT_LAYOUT.order].reverse(), collapsed: ['activity'] });
    expect(host.querySelector('input[aria-label="Show Search"]')).toBeNull();
    const pinned = host.querySelector<HTMLInputElement>('input[aria-label="Show Pinned forms"]')!;
    const activity = host.querySelector<HTMLInputElement>('input[aria-label="Show Recent activity"]')!;
    click(pinned);
    click(activity);
    expect(pinned.checked).toBe(false);
    click(button('Done'));
    // A hidden section is no longer collapsed (it comes back open when shown again).
    expect(onDone).toHaveBeenLastCalledWith(expect.objectContaining({ hidden: ['pinned', 'activity'], collapsed: [] }));
    click(host.querySelector<HTMLButtonElement>('button[aria-label="Reset to default"]')!);
    expect(rows()).toEqual(DEFAULT_LAYOUT.order);
    click(button('Done'));
    expect(onDone).toHaveBeenLastCalledWith(expect.objectContaining({ order: DEFAULT_LAYOUT.order, hidden: [], collapsed: [] }));
  });
});

describe('EditHome focus and the picked-up section', () => {
  it('focus starts on the Edit Home heading', () => {
    renderEdit();
    expect(document.activeElement).toBe(host.querySelector('h1'));
  });

  it('Space on another handle drops the picked-up section where it was moved, and names it', () => {
    renderEdit();
    const pinned = handle('Pinned forms');
    key(pinned, ' ');
    key(pinned, 'ArrowUp');
    const search = handle('Search');
    key(search, ' ');
    expect(rows()).toEqual(['search', 'quick', 'assess', 'overview', 'upcoming', 'attention', 'pinned', 'activity']);
    expect(pinned.getAttribute('aria-pressed')).toBe('false');
    expect(search.getAttribute('aria-pressed')).toBe('false');
    expect(host.querySelector('[aria-live]')!.textContent).toBe('Dropped Pinned forms, 7 of 8.');
  });

  it('Escape on another handle puts the picked-up section back and names it', () => {
    renderEdit();
    const pinned = handle('Pinned forms');
    key(pinned, ' ');
    key(pinned, 'ArrowUp');
    key(handle('Search'), 'Escape');
    expect(rows()).toEqual([...DEFAULT_LAYOUT.order]);
    expect(host.querySelector('[aria-live]')!.textContent).toBe('Cancelled. Pinned forms, 8 of 8.');
  });
});

describe('SectionCard', () => {
  it('keeps focus on the chevron when a toggle redraws the section (bare and self-drawn ones)', () => {
    let collapsed = false;
    const draw = () =>
      act(() =>
        root.render(
          <SectionCard sectionKey="quick" title="Quick actions" collapsed={collapsed} onToggle={() => ((collapsed = !collapsed), draw())} bare>
            <p>Body</p>
          </SectionCard>,
        ),
      );
    draw();
    const first = host.querySelector<HTMLButtonElement>('button[aria-controls]')!;
    first.focus();
    click(first);
    const now = host.querySelector<HTMLButtonElement>('button[aria-controls]')!;
    expect(now.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(now);
    click(now);
    expect(document.activeElement).toBe(host.querySelector('button[aria-controls]'));
  });

  it('the chevron collapses the section to its heading', () => {
    const onToggle = vi.fn();
    const draw = (collapsed: boolean) =>
      act(() =>
        root.render(
          <SectionCard sectionKey="activity" title="Recent activity" collapsed={collapsed} onToggle={onToggle} link={{ href: '/activity', label: 'View all' }}>
            <p>Body</p>
          </SectionCard>,
        ),
      );
    draw(false);
    const chevron = host.querySelector<HTMLButtonElement>('button[aria-controls]')!;
    expect(chevron.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('Body');
    click(chevron);
    expect(onToggle).toHaveBeenCalledOnce();
    draw(true);
    expect(host.querySelector('button[aria-controls]')!.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('button[aria-controls]')!.getAttribute('aria-label')).toBe('Show Recent activity');
    expect(host.textContent).not.toContain('Body');
    expect(host.textContent).not.toContain('View all');
    expect(host.querySelector('h2')!.textContent).toBe('Recent activity');
  });
});
