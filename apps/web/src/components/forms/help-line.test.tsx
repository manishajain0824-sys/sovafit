// @vitest-environment jsdom
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyForm, type FormQuestion } from '@caltracker/shared';

// A question's optional help line (23 Dec, questionnaire drawing): the coach types it in Edit question; the fill-in
// screen shows it as a grey italic line under the question, and nothing at all when there is none.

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

const { QuestionDialog } = await import('@/app/(coach)/assessments/forms/[id]/question-dialog');
const { QuestionInput } = await import('./answer-inputs');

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

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(input) as object;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function saveWithHelp(start: FormQuestion, typed: string): Promise<FormQuestion> {
  const onSave = vi.fn();
  act(() =>
    root.render(<QuestionDialog doc={emptyForm()} sectionTitle="Goals" question={start} isNew={false} onSave={onSave} onClose={() => {}} />),
  );
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Help line'));
  const box = label ? document.getElementById(label.htmlFor) as HTMLTextAreaElement | null : null;
  expect(box).not.toBeNull();
  expect(box!.maxLength).toBe(200);
  act(() => typeInto(box!, typed));
  const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
  await act(async () => {
    save.click();
    await Promise.resolve();
  });
  expect(onSave).toHaveBeenCalledTimes(1);
  return onSave.mock.calls[0]![0] as FormQuestion;
}

describe('Edit question: help line', () => {
  it('saves what the coach typed, trimmed', async () => {
    const saved = await saveWithHelp(Q, "  Tell us what's driving you to get support right now. ");
    expect(saved.help).toBe("Tell us what's driving you to get support right now.");
    expect(saved.title).toBe('What motivated you?');
  });
  it('clears the line when emptied', async () => {
    const saved = await saveWithHelp({ ...Q, help: 'Old line' }, '   ');
    expect('help' in saved).toBe(false);
  });
});

describe('fill-in question: help line', () => {
  const render = (q: FormQuestion) => act(() => root.render(<QuestionInput q={q} answer={undefined} onChange={() => {}} missing={false} />));
  it('shows the help line under the question', () => {
    render({ ...Q, help: 'Tell us what is driving you.' });
    const help = host.querySelector('[data-help]');
    expect(help?.textContent).toBe('Tell us what is driving you.');
  });
  it('adds nothing when there is none', () => {
    render(Q);
    expect(host.querySelector('[data-help]')).toBeNull();
  });
});
