// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Home's pinned forms (2026-12-02, coach feedback): every pinned form has a full-width "Fill in" button that opens the
// same "Who is it for?" (FillInDialog) as tapping the row, for that form.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/app/(coach)/assessments/forms/pin-actions', () => ({ pinForm: vi.fn(), setPinOrder: vi.fn(), unpinForm: vi.fn() }));
vi.mock('@/components/forms/fill-in-dialog', () => ({
  FillInDialog: ({ formId }: { formId: string }) => <div role="dialog" aria-label="Who is it for?" data-form={formId} />,
}));
vi.mock('@/components/more-menu', () => ({ MoreMenu: ({ label }: { label: string }) => <button aria-label={label}>⋯</button> }));
vi.mock('./pinned-forms-sheet', () => ({ PinnedFormsSheet: () => null }));

const { PinnedForms } = await import('./pinned-forms');

const FORMS = [
  { id: 'f1', name: 'Assessment Questionnaire', outline: '4 sections · 28 questions' },
  { id: 'f2', name: 'Newer form', outline: null },
];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const MORE = [3, 4, 5].map((n) => ({ id: `f${n}`, name: `Form ${n}`, outline: '1 section · 3 questions' }));
const render = (pins = ['f1', 'f2']) =>
  act(() => root.render(<PinnedForms forms={[...FORMS, ...MORE]} pins={pins} clients={[]} onRefresh={() => {}} />));
/** A form's Fill in: `below` (full width under the row, phones) or `row` (compact, at the row's end, wider screens). */
const fillIn = (name: string, where: 'below' | 'row' = 'below') =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="Fill in ${name}"][data-testid="pinned-form-fill-in-${where}"]`);

describe('PinnedForms: Fill in', () => {
  it('each pinned form has an outlined "Fill in" under the row (with the clipboard icon) and at its end, outside the row button', () => {
    render();
    const below = fillIn('Assessment Questionnaire')!;
    const inRow = fillIn('Assessment Questionnaire', 'row')!;
    expect(below.querySelector('svg')).not.toBeNull();
    // At the row's end, words only: the pinned column is narrow on desktop.
    expect(inRow.querySelector('svg')).toBeNull();
    for (const button of [below, inRow]) {
      expect(button.textContent).toBe('Fill in');
      expect(host.querySelector('button[aria-label="Assessment Questionnaire: fill in"]')!.contains(button)).toBe(false);
    }
    expect(below.closest('[class*="listRowFooter"]')!.className).toMatch(/fillInFooter/);
    expect(inRow.closest('[class*="listRowActions"]')).not.toBeNull();
    expect(inRow.className).toMatch(/fillInRow/);
  });

  it('is never copper ("Start assessment" is Home\'s one copper button), with 1 pin or 5', () => {
    for (const pins of [['f1'], ['f1', 'f2', 'f3', 'f4', 'f5']]) {
      render(pins);
      const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label^="Fill in "]')];
      expect(buttons).toHaveLength(pins.length * 2);
      for (const b of buttons) {
        expect(b.className).toMatch(/secondary/);
        expect(b.className).toMatch(/compact/);
        expect(b.className).not.toMatch(/primary/);
      }
    }
  });

  it('opens "Who is it for?" for that form', () => {
    render();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    act(() => fillIn('Assessment Questionnaire')!.click());
    expect(host.querySelector('[role="dialog"]')?.getAttribute('data-form')).toBe('f1');
  });

  it('the one at the row\'s end opens it for that form too', () => {
    render(['f1', 'f3']);
    act(() => fillIn('Form 3', 'row')!.click());
    expect(host.querySelector('[role="dialog"]')?.getAttribute('data-form')).toBe('f3');
  });

  it("a form this version can't open has the button, unavailable with the reason", () => {
    render();
    const button = fillIn('Newer form')!;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    act(() => button.click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    const reason = document.getElementById(button.getAttribute('aria-describedby')!);
    expect(reason?.textContent).toContain('newer version');
  });
});
