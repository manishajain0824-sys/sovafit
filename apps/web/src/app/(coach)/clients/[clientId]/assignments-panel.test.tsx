// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MealPlanTile, OnNow, ProgramButton } from './assignments-panel';
import type { AssignmentSummary } from './client-calendar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/open-layer', () => ({ useBackLayer: () => undefined, openLayer: (d: HTMLDialogElement) => d.setAttribute('open', '') }));
vi.mock('./actions', () => ({ unassignProgram: vi.fn() }));

const program = (id: string, startDate: string, endDate: string, programId: string | null = `p-${id}`) =>
  ({ id, programId, programName: `Program ${id}`, startDate, endDate, dates: [] }) as unknown as AssignmentSummary;
const running = program('now', '2026-12-07', '2027-01-03');
const next = program('next', '2027-01-04', '2027-01-31');

let root: Root;
let host: HTMLDivElement;
const show = (assignments: AssignmentSummary[], readOnly = false) =>
  act(() => root.render(createElement(ProgramButton, { assignments, today: '2026-12-24', readOnly, onMessage: () => undefined })));
const button = () => host.querySelector<HTMLButtonElement>('button[aria-label^="Program: "]');
const list = () => host.querySelector<HTMLUListElement>('ul[aria-label="Programs on the calendar"]')!;
const escape = (el: Element) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ProgramButton', () => {
  it('shows nothing with no program', () => {
    show([]);
    expect(host.innerHTML).toBe('');
  });

  it('one program: opens the list too, with a link to it and its options', () => {
    show([running]);
    expect(button()!.getAttribute('aria-label')).toBe('Program: Program now');
    expect(list().hidden).toBe(true);
    act(() => button()!.click());
    expect(button()!.getAttribute('aria-expanded')).toBe('true');
    expect(list().hidden).toBe(false);
    expect(list().querySelector('a')!.getAttribute('href')).toBe('/programs/p-now');
    expect(list().querySelector('[aria-label="Options for Program now"]')).not.toBeNull();
  });

  it('several: names the one running today and lists them all', () => {
    show([next, running]);
    expect(button()!.getAttribute('aria-label')).toBe('Program: Program now');
    expect(list().querySelectorAll('li')).toHaveLength(2);
  });

  it('a program deleted since: named, nothing to open', () => {
    show([program('gone', '2026-12-07', '2027-01-03', null)]);
    act(() => button()!.click());
    expect(list().textContent).toContain('Program gone');
    expect(list().querySelector('a')).toBeNull();
  });

  it('past client: the list has no options', () => {
    show([running], true);
    expect(list().querySelector('a')).not.toBeNull();
    expect(list().querySelector('[aria-label^="Options for"]')).toBeNull();
  });

  it('Escape closes the options menu first, then the list, with the focus back on the button', () => {
    show([running]);
    act(() => button()!.click());
    act(() => list().querySelector<HTMLButtonElement>('[aria-label^="Options for"]')!.click());
    escape(list().querySelector('[role="menuitem"]')!);
    expect(list().querySelector('[role="menu"]')).toBeNull();
    expect(list().hidden).toBe(false);
    escape(list().querySelector('a')!);
    expect(list().hidden).toBe(true);
    expect(document.activeElement).toBe(button());
  });
});

describe('On now tiles', () => {
  it('the program tile has the caps label, the name and a chevron', () => {
    show([running]);
    expect(button()!.textContent).toContain('Program');
    expect(button()!.textContent).toContain('Program now');
    expect(button()!.querySelector('svg:last-child')).not.toBeNull();
  });

  it('the meal plan tile keeps the cycle text and is no link and no button', () => {
    act(() => root.render(createElement(MealPlanTile, { name: 'Steady loss', cycleLabel: 'Week 2 of 4' })));
    const tile = host.querySelector('[data-testid="calendar-plan-bar"]')!;
    expect(tile.textContent).toContain('Meal plan');
    expect(tile.textContent).toContain('Steady loss · Week 2 of 4');
    expect(tile.querySelector('a, button')).toBeNull();
    expect(tile.querySelectorAll('svg')).toHaveLength(1);
  });

  it('the meal plan tile without a cycle shows the name alone', () => {
    act(() => root.render(createElement(MealPlanTile, { name: 'Steady loss', cycleLabel: null })));
    expect(host.textContent).toContain('Steady loss');
    expect(host.textContent).not.toContain('·');
  });
});

describe('OnNow', () => {
  const row = (assignments: AssignmentSummary[], plans: string[] = []) =>
    act(() =>
      root.render(
        createElement(OnNow, { assignments, today: '2026-12-24', readOnly: false, onMessage: () => undefined, mealPlans: plans.map((name) => ({ name })) }),
      ),
    );

  it('nothing to show: the row is empty, so the page leaves it out', () => {
    row([]);
    expect(host.firstElementChild!.childNodes).toHaveLength(0);
  });

  it('a refresh that takes the last program away keeps an open "Remove from calendar?" (no meal plan)', () => {
    row([running]);
    act(() => button()!.click());
    act(() => list().querySelector<HTMLButtonElement>('[aria-label^="Options for"]')!.click());
    act(() => list().querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
    const dialog = host.querySelector('dialog');
    expect(dialog).not.toBeNull();
    row([]);
    expect(host.querySelector('dialog')).toBe(dialog);
    expect(button()).toBeNull();
  });
});
