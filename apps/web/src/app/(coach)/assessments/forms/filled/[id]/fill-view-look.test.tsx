// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OTHER_CHOICE, type FormAnswers, type FormDoc } from '@caltracker/shared';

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
  addFormToClient: vi.fn(() => Promise.resolve({ ok: true as const })),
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
const render = async (answers: FormAnswers = {}, progress = 0, doc: FormDoc = DOC) => {
  act(() => {
    root.render(
      <FillView
        formId="f1"
        name="Assessment Questionnaire"
        doc={doc}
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

  it('a double tap on Next never completes the form: the last section is seen first', async () => {
    await render({}, 1);
    const next = button(/^Next/);
    await click(next);
    expect(sectionTitle()).toBe('Health');
    // Focus moved to the new section's title, so a second Enter does nothing.
    expect(document.activeElement).toBe(document.querySelector('h2'));
    const bottom = all('button').filter((b) => b.textContent === 'Mark complete')[1]!;
    expect(bottom).not.toBe(next);
    await click(next);
    await click(bottom);
    expect(document.body.textContent).not.toContain('left blank');
    expect(actions.completeFilledForm).not.toHaveBeenCalled();
    // Half a second later it works.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600);
    await click(bottom);
    expect(document.body.textContent).toContain('2 left blank — complete anyway?');
    clock.mockRestore();
  });

  it('the top Mark complete works straight after a section change', async () => {
    await render({}, 1);
    await click(button(/^Next/));
    await click(all('button').filter((b) => b.textContent === 'Mark complete')[0]!);
    expect(document.body.textContent).toContain('2 left blank — complete anyway?');
  });

  it('the "…" menu: arrow keys move between items, Tab out closes it', async () => {
    await render();
    await click(button('Form options'));
    const [keep, drop] = all('[role="menuitem"]');
    const key = (k: string) =>
      act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      });
    expect(document.activeElement).toBe(keep);
    key('ArrowDown');
    expect(document.activeElement).toBe(drop);
    key('ArrowDown');
    expect(document.activeElement).toBe(keep);
    key('ArrowUp');
    expect(document.activeElement).toBe(drop);
    key('Home');
    expect(document.activeElement).toBe(keep);
    key('End');
    expect(document.activeElement).toBe(drop);
    const outside = button('Back');
    act(() => {
      drop!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
    });
    expect(all('[role="menuitem"]')).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it('loads saved answers, and an answer whose option is gone picks nothing', async () => {
    await render({ q1: { choices: ['o2'] }, q2: { text: 'Sleep better' } });
    expect(radio('Build Muscle').getAttribute('aria-checked')).toBe('true');
    expect(radio('Lose Fat').getAttribute('aria-checked')).toBe('false');
    expect(input('Why does it matter?').value).toBe('Sleep better');
    act(() => {
      root.unmount();
    });
    root = createRoot(host);
    await render({ q1: { choices: ['gone'] } });
    expect(all('[role="radio"]').filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(0);
    expect(actions.saveFilledAnswer).not.toHaveBeenCalled();
  });

  it('saves the question id and the answer for every question type', async () => {
    await render({}, 0, TYPES);
    await click(radio('B'));
    await click(radio('Other', 'Pick one'));
    await type(input('Pick one: other'), 'Swim');
    await click(checkbox('Y'));
    await click(radio('Yes', 'Yes or no'));
    await click(radio('8', 'Scale'));
    await type(input('Hours'), '7.5', 'range');
    await type(input('Notes'), 'Knee hurts');
    await type(input('Weight'), '72,5');
    expect(actions.saveFilledAnswer.mock.calls as unknown[]).toEqual([
      ['f1', 'single', { choices: ['b'] }],
      ['f1', 'single', { choices: [OTHER_CHOICE] }],
      ['f1', 'single', { choices: [OTHER_CHOICE], other: 'Swim' }],
      ['f1', 'multi', { choices: ['y'] }],
      ['f1', 'yesno', { yes: true }],
      ['f1', 'rating', { n: 8 }],
      ['f1', 'slider', { n: 7.5 }],
      ['f1', 'text', { text: 'Knee hurts' }],
      ['f1', 'number', { n: 72.5 }],
    ]);
    expect(document.body.textContent).toContain('7.5 h');
  });

  it('shows Saving… while a save is out, then Not saved when it fails', async () => {
    let answer: (r: { ok: false; code: 'form_save_failed' }) => void = () => undefined;
    actions.saveFilledAnswer.mockImplementationOnce(() => new Promise((r) => (answer = r)) as never);
    await render();
    await click(radio('Lose Fat'));
    expect(status()).toBe('Saving…');
    act(() => {
      answer({ ok: false, code: 'form_save_failed' });
    });
    await tick();
    expect(status()).toBe('⚠ Not saved');
    // The next save that works clears it.
    await click(radio('Build Muscle'));
    expect(status()).toBe('Saved');
  });
});

const TYPES: FormDoc = {
  v: 1,
  sections: [
    {
      id: 'all',
      title: 'Every type',
      questions: [
        { id: 'single', title: 'Pick one', type: 'single', required: true, other: true, options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
        { id: 'multi', title: 'Pick some', type: 'multi', required: true, options: [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }] },
        { id: 'yesno', title: 'Yes or no', type: 'yesno', required: true },
        { id: 'rating', title: 'Scale', type: 'rating', required: true },
        { id: 'slider', title: 'Hours', type: 'slider', required: true, min: 4, max: 10, step: 0.5, unit: 'h' },
        { id: 'text', title: 'Notes', type: 'text', required: true },
        { id: 'number', title: 'Weight', type: 'number', required: true, unit: 'kg' },
      ],
    },
  ],
};
/** A radio (or checkbox), inside the question titled `group` when given. */
const pick = (role: string, name: string, group?: string) => {
  const scope = group
    ? all('[role="radiogroup"], [role="group"]').find((g) => document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent?.startsWith(group))
    : document.body;
  const el = [...(scope?.querySelectorAll<HTMLElement>(`[role="${role}"]`) ?? [])].find((r) => r.textContent === name);
  if (!el) throw new Error(`no ${role} ${name}`);
  return el;
};
const radio = (name: string, group?: string) => pick('radio', name, group);
const checkbox = (name: string, group?: string) => pick('checkbox', name, group);
const input = (label: string) => {
  const el =
    document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`) ??
    all('input[aria-labelledby]').find((i) => document.getElementById(i.getAttribute('aria-labelledby') ?? '')?.textContent?.startsWith(label));
  if (!el) throw new Error(`no input ${label}`);
  return el as HTMLInputElement;
};
/** Types into a text box and leaves it (which saves at once), or moves a slider. */
const type = async (el: HTMLInputElement, value: string, kind: 'text' | 'range' = 'text') => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event(kind === 'range' ? 'change' : 'input', { bubbles: true }));
  });
  if (kind === 'text')
    act(() => {
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
  await tick();
};
const status = () => document.querySelector('[role="status"]')?.textContent;

// "You can choose multiple." (drawing v9, 1798041360-870b): under the bar of a pick-several question, above the pills,
// in the help line's grey italic. A coach help line comes first on the same line. Pick-one questions never get it.
describe('the pick-several line', () => {
  const MULTIPLE = 'You can choose multiple.';
  /** The coach help line field arrives with the help-line branch; this doc carries it ahead of the schema. */
  const helpDoc = (help: string | undefined): FormDoc => ({
    v: 1,
    sections: [
      {
        id: 'h',
        title: 'Help',
        questions: [
          { id: 'm', title: 'Pick some', type: 'multi', required: true, options: [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }], ...(help ? { help } : {}) },
          { id: 's', title: 'Pick one', type: 'single', required: true, options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], ...(help ? { help } : {}) },
        ] as FormDoc['sections'][number]['questions'],
      },
    ],
  });
  const helpOf = (title: string) => {
    const q = all('[id^="q-"]').find((el) => el.querySelector('h3')?.textContent?.startsWith(title));
    if (!q) throw new Error(`no question ${title}`);
    return q.querySelector<HTMLElement>('[data-help]');
  };

  it('a pick-several question without a coach help line shows the line alone, under the bar and above the pills', async () => {
    await render({}, 0, helpDoc(undefined));
    const line = helpOf('Pick some');
    expect(line?.textContent).toBe(MULTIPLE);
    expect(line?.previousElementSibling?.querySelector('h3')).not.toBeNull();
    expect(line?.nextElementSibling?.getAttribute('role')).toBe('group');
    expect(line?.nextElementSibling?.getAttribute('aria-describedby')).toBe(line?.id);
    expect(document.body.textContent).not.toContain('Pick any');
  });

  it("a pick-several question with a coach help line shows the coach's line first, then the hint, on one line", async () => {
    await render({}, 0, helpDoc('Tick every day you train.'));
    const line = helpOf('Pick some');
    expect(line?.textContent).toBe(`Tick every day you train. ${MULTIPLE}`);
    expect(line?.closest('[id^="q-"]')?.querySelectorAll('[data-help]')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('Pick any');
  });

  it('a pick-one question without a coach help line shows no line', async () => {
    await render({}, 0, helpDoc(undefined));
    expect(helpOf('Pick one')).toBeNull();
    expect(document.body.textContent?.match(/You can choose multiple\./g)).toHaveLength(1);
  });

  it("a pick-one question with a coach help line shows only the coach's line", async () => {
    await render({}, 0, helpDoc('Choose the closest.'));
    expect(helpOf('Pick one')?.textContent).toBe('Choose the closest.');
  });

  it('a completed (locked) form shows the answers without the line', async () => {
    const { FilledDone } = await import('./filled-done');
    act(() => {
      root.render(
        <FilledDone
          formId="f1"
          name="Assessment Questionnaire"
          personName="John White"
          createdAt="2026-12-01T10:00:00Z"
          doc={helpDoc('Tick every day you train.')}
          answers={{ m: { choices: ['x', 'y'] }, s: { choices: ['a'] } }}
          clients={[]}
        />,
      );
    });
    await tick();
    expect(document.body.textContent).toContain('Pick some');
    expect(document.body.textContent).not.toContain(MULTIPLE);
    expect(document.body.textContent).not.toContain('Pick any');
  });
});

// Round 10 look check: a typed number keeps its unit in the box ("72 kg"), and number picks share the scale's circles.
describe('numbers as drawn', () => {
  const NUMBERS: FormDoc = {
    v: 1,
    sections: [
      {
        id: 'n',
        title: 'Numbers',
        questions: [
          { id: 'w', title: 'Weight today', type: 'number', required: false, unit: 'kg' },
          { id: 'plain', title: 'Resting pulse', type: 'number', required: false },
          { id: 'days', title: 'Days a week', type: 'single', required: false, options: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `d${n}`, label: String(n) })) },
          { id: 'yn', title: 'Pick one', type: 'single', required: false, options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
          { id: 'r', title: 'Stress lately', type: 'rating', required: false },
        ],
      },
    ],
  };
  const unitOf = (id: string) => document.querySelector(`#q-${id} [data-unit]`)?.textContent ?? null;

  it('shows the unit after a saved or typed number, and not in an empty box or without a unit', async () => {
    await render({ w: { n: 72 }, plain: { n: 60 } }, 0, NUMBERS);
    expect(unitOf('w')).toBe('72 kg');
    // The space is part of the unit's own text: the browser drops one that stands alone here.
    expect(document.querySelector('#q-w [data-unit]')?.lastChild?.textContent).toBe(' kg');
    expect(unitOf('plain')).toBeNull();
    await type(input('Weight today'), '80.5');
    expect(unitOf('w')).toBe('80.5 kg');
    expect(actions.saveFilledAnswer).toHaveBeenLastCalledWith('f1', 'w', { n: 80.5 });
    await type(input('Weight today'), '');
    expect(unitOf('w')).toBeNull();
  });

  it('leaves the unit out when the number is too long for the box', async () => {
    await render({}, 0, NUMBERS);
    await type(input('Weight today'), '1234567890');
    expect(unitOf('w')).toBeNull();
  });

  it('a pick of only numbers uses the number circles; worded picks do not; 0 to 10 breaks after 5', async () => {
    await render({}, 0, NUMBERS);
    const group = (id: string) => document.querySelector(`#q-${id} [role="radiogroup"]`)!;
    expect(group('days').className).toMatch(/numbers/);
    expect(group('yn').className).not.toMatch(/numbers/);
    expect(group('r').querySelector('i')?.previousElementSibling?.textContent).toBe('5');
  });
});

// Drawing 1798050007-5225 (MJ: "Yes, build it"): an unanswered slider is only outlined and never reads as a picked value.
describe('a slider before it is answered', () => {
  const SLIDER: FormDoc = {
    v: 1,
    sections: [{ id: 's', title: 'Sleep', questions: [{ id: 'z', title: 'Hours', type: 'slider', required: false, min: 4, max: 10, step: 0.5, unit: 'h' }] }],
  };
  const slider = () => input('Hours');
  const wrap = () => slider().parentElement!;
  const pointerUp = async (clientX: number) => {
    const el = slider();
    // 324 px wide from x = 0: the circle on the middle value is centered at 162.
    el.getBoundingClientRect = () => ({ left: 0, width: 324, top: 0, height: 44, right: 324, bottom: 44, x: 0, y: 0, toJSON: () => ({}) });
    act(() => {
      el.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX }));
    });
    await tick();
  };
  const press = async (key: string) => {
    act(() => {
      slider().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
    await tick();
  };

  it('one tap on the middle circle saves the middle value', async () => {
    await render({}, 0, SLIDER);
    expect(wrap().className).toMatch(/unanswered/);
    expect(wrap().textContent).toBe('–');
    await pointerUp(170);
    expect(actions.saveFilledAnswer).toHaveBeenCalledTimes(1);
    expect(actions.saveFilledAnswer).toHaveBeenCalledWith('f1', 'z', { n: 7 });
    expect(wrap().className).not.toMatch(/unanswered/);
    expect(wrap().textContent).toBe('7 h');
  });

  it('a tap away from the circle does not save the middle value, and an answered slider is left alone', async () => {
    await render({}, 0, SLIDER);
    await pointerUp(300);
    expect(actions.saveFilledAnswer).not.toHaveBeenCalled();
    await type(slider(), '8.5', 'range');
    expect(actions.saveFilledAnswer).toHaveBeenCalledTimes(1);
    await pointerUp(162);
    expect(actions.saveFilledAnswer).toHaveBeenCalledTimes(1);
  });

  it('the keyboard: Enter or Space picks the middle value, other keys are left to the browser', async () => {
    await render({}, 0, SLIDER);
    await press('Tab');
    expect(actions.saveFilledAnswer).not.toHaveBeenCalled();
    await press('Enter');
    expect(actions.saveFilledAnswer).toHaveBeenLastCalledWith('f1', 'z', { n: 7 });
    expect(wrap().textContent).toBe('7 h');
  });

  it('a screen reader hears "Not answered" until the first change, then the value', async () => {
    await render({}, 0, SLIDER);
    expect(slider().getAttribute('aria-valuetext')).toBe('Not answered');
    await type(slider(), '8.5', 'range');
    expect(slider().getAttribute('aria-valuetext')).toBe('8.5 h');
    expect(actions.saveFilledAnswer).toHaveBeenLastCalledWith('f1', 'z', { n: 8.5 });
  });
});
