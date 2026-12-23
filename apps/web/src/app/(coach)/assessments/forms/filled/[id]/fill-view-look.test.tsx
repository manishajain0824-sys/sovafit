// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormAnswers, FormDoc } from '@caltracker/shared';

// The coach's fill-in screen (drawing 1798034734-41ec): header with ‹ Forms, Saved, Mark complete and "…", a step row
// you can tap, the section card, question bars and a Back / Next bar. Saving, resuming and discard work as before.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/assessments/forms/filled/f1',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push }),
}));
const actions = vi.hoisted(() => ({
  saveFilledAnswer: vi.fn(() => Promise.resolve({ ok: true as const })),
  setFilledProgress: vi.fn(() => Promise.resolve({ ok: true as const })),
  completeFilledForm: vi.fn(() => Promise.resolve({ ok: true as const, clientId: null })),
  discardFilledForm: vi.fn(() => Promise.resolve({ ok: true as const })),
}));
vi.mock('../actions', () => actions);
const discardLater = vi.fn<(x: unknown) => void>();
vi.mock('@/lib/pending-discard', () => ({ discardLater: (x: unknown) => {
    discardLater(x);
  }, undoDiscard: vi.fn() }));

import { FillView } from './fill-view';

const DOC: FormDoc = {
  v: 1,
  sections: [
    {
      id: 's1',
      title: 'Goals & Motivation',
      questions: [
        { id: 'q1', title: 'Main goal', type: 'single', required: true, options: [{ id: 'o1', label: 'Lose Fat' }, { id: 'o2', label: 'Build Muscle' }] },
        { id: 'q2', title: 'Why does it matter?', type: 'text', required: false },
      ],
    },
    { id: 's2', title: 'Exercise history', questions: [{ id: 'q3', title: 'Exercising now?', type: 'yesno', required: true }] },
    { id: 's3', title: 'Health', questions: [{ id: 'q4', title: 'Stress lately', type: 'rating', required: false }] },
  ],
};

let host: HTMLDivElement;
let root: Root;
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const render = async (answers: FormAnswers = {}, progress = 0) => {
  act(() => {
    root.render(
      <FillView
        formId="f1"
        name="Assessment Questionnaire"
        doc={DOC}
        initialAnswers={answers}
        initialProgress={progress}
        person={{ name: 'John White', initials: 'JW', linked: false }}
        backHref="/assessments/forms?view=filled"
        backLabel="Forms"
      />,
    );
  });
  await tick();
};
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const button = (name: string | RegExp) => {
  const b = all('button, a').find((el) => {
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
    return typeof name === 'string' ? label === name : name.test(label);
  });
  if (!b) throw new Error(`no button ${String(name)}`);
  return b;
};
const click = async (el: HTMLElement) => {
  act(() => {
    el.click();
  });
  await tick();
};
const steps = () => all('[data-step]');
const sectionTitle = () => document.querySelector('h2')?.textContent;

beforeAll(() => {
  window.scrollTo = vi.fn();
  // jsdom has no modal dialogs.
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal: () => void; close: () => void };
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  // eslint-disable-next-line @typescript-eslint/unbound-method -- only checks whether jsdom has it
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
});
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.innerHTML = '';
});

describe('fill-in screen', () => {
  it('shows the header, the person, the step row with "1 of 3" and the section card', async () => {
    await render();
    expect(button(/Forms/).getAttribute('href')).toBe('/assessments/forms?view=filled');
    expect(document.body.textContent).toContain('Saved');
    expect(document.querySelector('h1')?.textContent).toBe('Assessment Questionnaire');
    expect(document.body.textContent).toContain('· Filled by you, in person');
    expect(document.body.textContent).toContain('Not linked');
    expect(steps().map((s) => s.textContent)).toEqual(['1Goals', '2Exercise', '3Health']);
    expect(steps()[0]!.getAttribute('aria-current')).toBe('step');
    expect(document.body.textContent).toContain('1 of 3');
    expect(document.body.textContent).toContain('33%');
    expect(sectionTitle()).toBe('Goals & Motivation');
    expect(document.body.textContent).toContain('(optional)');
    expect(document.body.textContent).not.toContain('Pick any');
    // The ✕ is gone: Keep draft and Discard form live behind "…".
    expect(document.querySelector('[aria-label="Close form"]')).toBeNull();
  });

  it('Back on section 1 asks "Leave this form?", like ‹ Forms', async () => {
    await render();
    await click(button('Back'));
    expect(document.body.textContent).toContain('Leave this form?');
  });

  it('Back on section 1 › Discard form discards with Undo, like "…" › Discard form', async () => {
    await render();
    await click(button('Back'));
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const drop = [...dialog.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Discard form')!;
    act(() => drop.click());
    await vi.waitFor(async () => {
      await tick();
      expect(discardLater).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1', href: '/assessments/forms/filled/f1' }));
    });
    expect(push).toHaveBeenCalledWith('/assessments/forms?view=filled');
  });

  it('Back on a later section goes one section back', async () => {
    await render({}, 1);
    expect(sectionTitle()).toBe('Exercise history');
    await click(button('Back'));
    expect(sectionTitle()).toBe('Goals & Motivation');
    expect(document.body.textContent).not.toContain('Leave this form?');
  });

  it('the "…" menu holds Keep draft and Discard form', async () => {
    await render();
    const more = button('Form options');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(all('[role="menuitem"]').map((m) => m.textContent)).toEqual(['Keep draft', 'Discard form']);
    await click(button('Keep draft'));
    expect(push).toHaveBeenCalledWith('/assessments/forms?view=filled');
    expect(discardLater).not.toHaveBeenCalled();
  });

  it('Discard form from the "…" menu discards with Undo, Escape closes the menu', async () => {
    await render();
    await click(button('Form options'));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(all('[role="menuitem"]')).toHaveLength(0);
    await click(button('Form options'));
    await click(button('Discard form'));
    expect(discardLater).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }));
    expect(push).toHaveBeenCalledWith('/assessments/forms?view=filled');
  });

  it('tapping a step jumps to that section and saves how far the coach got', async () => {
    await render();
    await click(steps()[2]!);
    expect(sectionTitle()).toBe('Health');
    expect(steps()[2]!.getAttribute('aria-current')).toBe('step');
    expect(actions.setFilledProgress).toHaveBeenCalledWith('f1', 2);
    expect(document.body.textContent).toContain('3 of 3');
    expect(document.body.textContent).toContain('100%');
  });

  it('a passed section with a required answer missing shows a red "!"; an answered one a tick', async () => {
    await render({ q3: { yes: true } }, 0);
    await click(button(/^Next/));
    await click(button(/^Next/));
    const [s1, s2] = steps();
    expect(s1!.dataset.step).toBe('miss');
    expect(s1!.textContent).toBe('!Goals');
    expect(s1!.getAttribute('aria-label')).toBe('Goals, answer missing');
    expect(s2!.dataset.step).toBe('done');
    expect(s2!.getAttribute('aria-label')).toBe('Exercise, done');
    // Back on the section, the empty required question is red with "Required".
    await click(s1!);
    const bad = all('[data-missing]');
    expect(bad).toHaveLength(1);
    expect(bad[0]!.textContent).toContain('Main goal');
    expect(bad[0]!.textContent).toContain('Required');
  });

  it('a section not passed yet shows no "!" and no red question', async () => {
    await render();
    expect(steps()[0]!.dataset.step).toBe('cur');
    expect(all('[data-missing]')).toHaveLength(0);
  });

  it('Mark complete with something missing asks first', async () => {
    await render();
    await click(button('Mark complete'));
    expect(document.body.textContent).toContain('2 left blank — complete anyway?');
    expect(actions.completeFilledForm).not.toHaveBeenCalled();
  });

  it('on the last section the bottom bar has the filled Mark complete and no Next', async () => {
    await render({ q1: { choices: ['o1'] }, q3: { yes: false } }, 2);
    expect(all('button').filter((b) => b.textContent === 'Mark complete')).toHaveLength(2);
    expect(() => button(/^Next/)).toThrow();
    await click(all('button').filter((b) => b.textContent === 'Mark complete')[1]!);
    expect(actions.completeFilledForm).toHaveBeenCalledWith('f1');
  });
});
