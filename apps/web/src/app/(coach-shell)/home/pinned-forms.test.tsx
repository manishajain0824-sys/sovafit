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

const render = () => act(() => root.render(<PinnedForms forms={FORMS} pins={['f1', 'f2']} clients={[]} onRefresh={() => {}} />));
const fillIn = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="Fill in ${name}"]`);

describe('PinnedForms: Fill in', () => {
  it('each pinned form has a primary "Fill in" button with the clipboard icon, outside the row button', () => {
    render();
    const button = fillIn('Assessment Questionnaire')!;
    expect(button).not.toBeNull();
    expect(button.textContent).toBe('Fill in');
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.className).toMatch(/primary/);
    expect(button.closest('[class*="listRowFooter"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Assessment Questionnaire: fill in"]')!.contains(button)).toBe(false);
  });

  it('opens "Who is it for?" for that form', () => {
    render();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    act(() => fillIn('Assessment Questionnaire')!.click());
    expect(host.querySelector('[role="dialog"]')?.getAttribute('data-form')).toBe('f1');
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
