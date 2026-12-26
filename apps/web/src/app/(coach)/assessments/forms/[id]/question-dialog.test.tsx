// @vitest-environment jsdom
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyForm, type FormQuestion } from '@caltracker/shared';

// The builder's help line boxes (23 Dec): Edit question and New / Rename section each take an optional help line.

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
  ErrorText: () => <p>required</p>,
  PageHeader: () => null,
  PhoneActionBar: () => null,
  Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('../actions', () => ({ createForm: vi.fn(), deleteForm: vi.fn(), saveForm: vi.fn() }));

const { QuestionDialog } = await import('./question-dialog');
const { SectionNameDialog } = await import('./builder');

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

/** The drawing's Help box (q-builder boards): "Help line (optional)", "n/200" at the label's right, its placeholder. */
function helpBox(placeholder: string): { box: HTMLTextAreaElement; count: () => string | null | undefined } {
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent === 'Help line (optional)');
  expect(label).toBeDefined();
  const box = document.getElementById(label!.htmlFor) as HTMLTextAreaElement;
  expect(box.tagName).toBe('TEXTAREA');
  expect(box.placeholder).toBe(placeholder);
  expect(box.maxLength).toBe(200);
  const count = () => label!.parentElement?.querySelector('[data-count]')?.textContent;
  expect(count()).toBe(`${box.value.length}/200`);
  return { box, count };
}

async function saveWithHelp(start: FormQuestion, typed: string): Promise<FormQuestion> {
  const onSave = vi.fn();
  act(() =>
    root.render(<QuestionDialog doc={emptyForm()} sectionTitle="Goals" question={start} isNew={false} onSave={onSave} onClose={() => {}} />),
  );
  const { box, count } = helpBox('Shown under the question.');
  act(() => typeInto(box, typed));
  expect(count()).toBe(`${typed.length}/200`);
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

describe('New / Rename section: help line', () => {
  async function save(initialHelp: string | undefined, typed: string) {
    const onSave = vi.fn();
    act(() => root.render(<SectionNameDialog initial="Goals" initialHelp={initialHelp} mode="rename" onSave={onSave} onClose={() => {}} />));
    const { box, count } = helpBox('Shown under the section title.');
    expect(box.value).toBe(initialHelp ?? '');
    act(() => typeInto(box, typed));
    expect(count()).toBe(`${typed.length}/200`);
    const btn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    await act(async () => {
      btn.click();
      await Promise.resolve();
    });
    return onSave.mock.calls[0] as [string, string];
  }
  it('hands back the name and what the coach typed', async () => {
    expect(await save(undefined, 'Help us understand what you want.')).toEqual(['Goals', 'Help us understand what you want.']);
  });
  it('shows the saved line and hands back an emptied one', async () => {
    expect(await save('Old line', '')).toEqual(['Goals', '']);
  });
});
