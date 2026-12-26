// @vitest-environment jsdom
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormDoc } from '@caltracker/shared';

// Fill in myself (QN9): a section's help line shows under its title, and nothing (no empty line) when it has none.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('../actions', () => ({ completeFilledForm: vi.fn(), discardFilledForm: vi.fn(), saveFilledAnswer: vi.fn(), setFilledProgress: vi.fn() }));
vi.mock('@/lib/pending-discard', () => ({ discardLater: vi.fn(), undoDiscard: vi.fn() }));
vi.mock('@/components/ui', () => ({
  AdaptiveDialog: forwardRef<{ close: () => Promise<void>; requestClose: () => void }, { children: ReactNode }>(function Dialog({ children }, ref) {
    useImperativeHandle(ref, () => ({ close: async () => {}, requestClose: () => {} }));
    return <div role="dialog">{children}</div>;
  }),
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  ErrorText: () => null,
}));

const { FillView } = await import('./fill-view');

const DOC: FormDoc = {
  v: 1,
  sections: [
    { id: 's1', title: 'Goals & Motivation', help: 'Help us understand what you want to achieve.', questions: [{ id: 'q1', title: 'Why now?', type: 'text', required: false }] },
    { id: 's2', title: 'Health', questions: [{ id: 'q2', title: 'Any pain?', type: 'yesno', required: false }] },
  ],
};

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

const render = (progress: number) =>
  act(() =>
    root.render(
      <FillView
        formId="f1"
        name="Intake"
        doc={DOC}
        initialAnswers={{}}
        initialProgress={progress}
        person={{ name: 'Vera', initials: 'V', linked: true }}
        backHref="/assessments/forms"
        backLabel="Forms"
      />,
    ),
  );

describe('fill in myself: section help line', () => {
  it('shows the help line right under the section title', () => {
    render(0);
    const title = [...host.querySelectorAll('h2')].find((h) => h.textContent === 'Goals & Motivation')!;
    const help = title.nextElementSibling;
    expect(help?.hasAttribute('data-section-help')).toBe(true);
    expect(help?.textContent).toBe('Help us understand what you want to achieve.');
  });
  it('adds nothing under a section without one', () => {
    render(1);
    expect([...host.querySelectorAll('h2')].some((h) => h.textContent === 'Health')).toBe(true);
    expect(host.querySelector('[data-section-help]')).toBeNull();
  });
});
