// @vitest-environment jsdom
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormDoc, FormQuestion } from '@caltracker/shared';

// Help lines (23 Dec, questionnaire drawing): the fill-in screen and the preview show a question's help as a grey italic
// line under it and a section's under its title, tied to the answer controls for screen readers; nothing when absent.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/components/ui', () => ({
  AdaptiveDialog: forwardRef<{ close: () => Promise<void>; requestClose: () => void }, { children: ReactNode; footer: ReactNode }>(
    function Dialog({ children, footer }, ref) {
      useImperativeHandle(ref, () => ({ close: async () => {}, requestClose: () => {} }));
      return (
        <div role="dialog">
          {children}
          {footer}
        </div>
      );
    },
  ),
  Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));

const { QuestionInput } = await import('./answer-inputs');
const { FormPreview } = await import('./form-preview');

const Q: FormQuestion = { id: 'why', title: 'What motivated you?', type: 'text', required: false };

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

const described = (el: Element | null) =>
  (el?.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent);

describe('fill-in question: help line', () => {
  const render = (q: FormQuestion, missing = false) =>
    act(() => root.render(<QuestionInput q={q} answer={undefined} onChange={() => {}} missing={missing} />));
  it('shows the help line under the question', () => {
    render({ ...Q, help: 'Tell us what is driving you.' });
    expect(host.querySelector('[data-help]')?.textContent).toBe('Tell us what is driving you.');
  });
  it('adds nothing when there is none', () => {
    render(Q);
    expect(host.querySelector('[data-help]')).toBeNull();
    expect(host.querySelector('input')!.hasAttribute('aria-describedby')).toBe(false);
  });
  it('puts the help line first and "You can choose multiple." after it, on one line', () => {
    render({ ...Q, type: 'multi', options: [{ id: 'a', label: 'A' }], help: 'Pick what fits best.' });
    expect([...host.querySelectorAll('[data-help]')].map((p) => p.textContent)).toEqual(['Pick what fits best. You can choose multiple.']);
    expect(described(host.querySelector('[role="group"]'))).toEqual(['Pick what fits best. You can choose multiple.']);
  });
  it('ties the help line to the text and number boxes', () => {
    render({ ...Q, help: 'In your own words.' });
    expect(described(host.querySelector('input'))).toEqual(['In your own words.']);
    render({ ...Q, type: 'number', unit: 'h', help: 'Roughly is fine.' });
    expect(described(host.querySelector('input'))).toEqual(['Roughly is fine.']);
  });
  it('ties it to choice chips, yes / no, 0–10 and the slider, next to the missing note', () => {
    const help = 'Pick what fits best.';
    render({ ...Q, type: 'single', options: [{ id: 'a', label: 'A' }], help }, true);
    expect(described(host.querySelector('[role="radiogroup"]'))).toEqual([help, 'Required']);
    render({ ...Q, type: 'yesno', help });
    expect(described(host.querySelector('[role="radiogroup"]'))).toEqual([help]);
    render({ ...Q, type: 'rating', help });
    expect(described(host.querySelector('[role="radiogroup"]'))).toEqual([help]);
    render({ ...Q, type: 'slider', min: 0, max: 10, step: 1, help });
    expect(described(host.querySelector('input[type="range"]'))).toEqual([help]);
  });
});

describe('preview: help lines', () => {
  const doc: FormDoc = {
    v: 1,
    sections: [
      { id: 's1', title: 'Goals & Motivation', help: 'Help us understand what you want to achieve.', questions: [{ ...Q, help: 'Tell us why now.' }] },
      { id: 's2', title: 'Health', questions: [{ ...Q, id: 'q2', title: 'Any pain?' }] },
    ],
  };
  it('shows section and question help lines, and nothing where there is none', () => {
    act(() => root.render(<FormPreview name="Intake" doc={doc} onClose={() => {}} />));
    const [s1, s2] = [...host.querySelectorAll('section')];
    expect(s1!.querySelector('[data-section-help]')?.textContent).toBe('Help us understand what you want to achieve.');
    expect(described(s1!)).toEqual(['Help us understand what you want to achieve.']);
    expect(s1!.querySelector('[data-help]')?.textContent).toBe('Tell us why now.');
    expect(s2!.querySelector('[data-section-help]')).toBeNull();
    expect(s2!.querySelector('[data-help]')).toBeNull();
    expect(s2!.hasAttribute('aria-describedby')).toBe(false);
  });
});
