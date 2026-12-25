// @vitest-environment jsdom
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyForm, type FormQuestion } from '@caltracker/shared';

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
  Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));

const { QuestionDialog, moveOption } = await import('./question-dialog');

const opt = (id: string, label: string) => ({ id, label });
const Q: FormQuestion = {
  id: 'q1',
  title: 'How often do you stretch?',
  type: 'single',
  required: false,
  options: [opt('a', 'Never'), opt('b', 'Sometimes'), opt('c', 'Often'), opt('d', 'Every day')],
};

let host: HTMLDivElement;
let root: Root;
let saved: FormQuestion | undefined;
beforeEach(() => {
  saved = undefined;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<QuestionDialog doc={emptyForm()} sectionTitle="Goals" question={Q} isNew={false} onSave={(q) => (saved = q)} onClose={() => {}} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const btn = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const labels = () => [...host.querySelectorAll('[class*="answer"] button[aria-pressed], .answer button[aria-pressed]')].map((b) => b.textContent);
const tap = (el: HTMLElement) => act(() => el.click());
const pick = (name: string) => tap(btn(`${name}, tap to move or rename`)!);
const save = async () => {
  await act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!.click();
    await Promise.resolve();
  });
};

describe('moveOption', () => {
  it('moves only the place, keeping every id and label', () => {
    const out = moveOption(Q.options!, 0, 2);
    expect(out.map((o) => o.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(out.map((o) => o.label)).toEqual(['Sometimes', 'Often', 'Never', 'Every day']);
  });
  it('leaves the list alone for the same or an out-of-range place', () => {
    expect(moveOption(Q.options!, 1, 1)).toEqual(Q.options);
    expect(moveOption(Q.options!, 0, 9)).toEqual(Q.options);
    expect(moveOption(Q.options!, -1, 0)).toEqual(Q.options);
  });
});

describe('answers: tap for arrows', () => {
  it('shows no arrows until an answer is tapped, then arrows beside it', () => {
    expect(host.querySelector('[role="group"]')).toBeNull();
    pick('Often');
    expect(btn('Move Often left')).toBeTruthy();
    expect(btn('Move Often right')).toBeTruthy();
    expect(host.textContent).toContain('tap to rename or move');
  });
  it('the left arrow moves it one place left and the order is saved with the same ids', async () => {
    pick('Often');
    tap(btn('Move Often left')!);
    await save();
    expect(saved!.options!.map((o) => o.label)).toEqual(['Never', 'Often', 'Sometimes', 'Every day']);
    expect(saved!.options!.map((o) => o.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });
  it('the right arrow moves it one place right', async () => {
    pick('Never');
    tap(btn('Move Never right')!);
    await save();
    expect(saved!.options!.map((o) => o.label)).toEqual(['Sometimes', 'Never', 'Often', 'Every day']);
  });
  it('the first answer has no left arrow and the last no right arrow', () => {
    pick('Never');
    expect(btn('Move Never left')!.disabled).toBe(true);
    expect(btn('Move Never right')!.disabled).toBe(false);
    pick('Every day');
    expect(btn('Move Every day right')!.disabled).toBe(true);
    expect(btn('Move Every day left')!.disabled).toBe(false);
    expect(host.querySelectorAll('[role="group"]').length).toBe(1);
  });
  it('tapping the picked answer again renames it', () => {
    pick('Often');
    tap(btn('Rename Often')!);
    expect(host.querySelector('input[aria-label="Answer"]')).toBeTruthy();
  });
  it('mouse drag still reorders', () => {
    const chips = [...host.querySelectorAll<HTMLElement>('[draggable="true"]')];
    act(() => void chips[0]!.dispatchEvent(new Event('dragstart', { bubbles: true })));
    act(() => void chips[2]!.dispatchEvent(new Event('drop', { bubbles: true })));
    return save().then(() => expect(saved!.options!.map((o) => o.label)).toEqual(['Sometimes', 'Often', 'Never', 'Every day']));
  });
  it('the X is a 44 px tap target', async () => {
    const css = (await import('node:fs')).readFileSync(`${__dirname}/builder.module.css`, 'utf8');
    expect(css).toMatch(/\.answerRemove \{[^}]*width: 44px; height: 44px/);
  });
});
