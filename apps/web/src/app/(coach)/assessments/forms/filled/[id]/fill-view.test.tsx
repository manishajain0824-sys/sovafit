// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormAnswer, FormDoc, FormQuestion } from '@caltracker/shared';

// Filling a form in himself: an answer whose save failed is not lost when a later answer saves fine. It goes again
// with the next save and on Mark complete; "Not saved" stays until every answer is in, and Mark complete waits for it.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const saveFilledAnswer = vi.fn<(formId: string, questionId: string, value: unknown) => Promise<{ ok: true } | { ok: false; code: 'form_save_failed' }>>();
const completeFilledForm = vi.fn(() => Promise.resolve({ ok: true as const, clientId: 'c1' }));
const push = vi.fn();
vi.mock('../actions', () => ({
  saveFilledAnswer: (...a: [string, string, unknown]) => saveFilledAnswer(...a),
  completeFilledForm: () => completeFilledForm(),
  discardFilledForm: vi.fn(),
  setFilledProgress: vi.fn(() => Promise.resolve({ ok: true })),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/pending-discard', () => ({ discardLater: vi.fn(), undoDiscard: vi.fn() }));
vi.mock('@/components/forms/answer-inputs', () => ({
  SectionInputs: ({ section, onAnswer }: { section: { questions: FormQuestion[] }; onAnswer: (q: FormQuestion, a: FormAnswer) => void }) => (
    <div>
      {section.questions.map((q) => (
        <button key={q.id} type="button" aria-label={`answer ${q.id}`} onClick={() => onAnswer(q, { text: `${q.id}-v` })} />
      ))}
    </div>
  ),
}));

const { FillView } = await import('./fill-view');

const DOC: FormDoc = {
  v: 1,
  sections: [
    {
      id: 's1',
      title: 'About you',
      questions: [
        { id: 'q1', title: 'Goal', type: 'text', required: false },
        { id: 'q2', title: 'Injuries', type: 'text', required: false },
      ],
    },
  ],
};
const OK = { ok: true } as const;
const FAIL = { ok: false, code: 'form_save_failed' } as const;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  saveFilledAnswer.mockReset();
  completeFilledForm.mockClear();
  push.mockClear();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <FillView
        formId="form-1"
        name="Intake"
        doc={DOC}
        initialAnswers={{}}
        initialProgress={0}
        person={{ name: 'Ana', initials: 'A', linked: true }}
        backHref="/assessments/forms"
        backLabel="Forms"
      />,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));
// Wait for the result, not a fixed beat: a slow runner needs more than one tick.
const eventually = (fn: () => void) =>
  act(async () => {
    await vi.waitFor(fn, { timeout: 4000 });
  });
const tap = async (label: string) => {
  act(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());
  await settle();
};
/** A button by its words (Back, Keep draft…). */
const clickText = async (text: string) => {
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!.click());
  await settle();
};
const markComplete = async () => {
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Mark complete')!.click());
  await settle();
};
const status = () => host.querySelector('[role="status"]')!.textContent;
const alertCodes = () => [...host.querySelectorAll('[role="alert"]')].map((p) => p.getAttribute('data-error-code'));

describe('FillView: a failed answer is kept and sent again', () => {
  it('a later good save of another question keeps "Not saved" while the first answer is still missing', async () => {
    saveFilledAnswer.mockImplementation((_f, id) => Promise.resolve(id === 'q1' ? FAIL : OK));
    await tap('answer q1');
    await eventually(() => expect(status()).toMatch(/Not saved/));
    await tap('answer q2');
    await eventually(() => expect(status()).toMatch(/Not saved/));
    expect(alertCodes()).toContain('form_save_failed');
    expect(saveFilledAnswer).toHaveBeenCalledWith('form-1', 'q1', { text: 'q1-v' });
    expect(saveFilledAnswer).toHaveBeenCalledWith('form-1', 'q2', { text: 'q2-v' });
  });

  it('the next save sends the failed answer again; once it is in, "Saved"', async () => {
    saveFilledAnswer.mockResolvedValueOnce(FAIL).mockResolvedValue(OK);
    await tap('answer q1');
    await eventually(() => expect(status()).toMatch(/Not saved/));
    await tap('answer q2');
    await eventually(() => expect(status()).toBe('Saved'));
    expect(alertCodes()).toEqual([]);
    expect(saveFilledAnswer.mock.calls.filter((c) => c[1] === 'q1')).toEqual([
      ['form-1', 'q1', { text: 'q1-v' }],
      ['form-1', 'q1', { text: 'q1-v' }],
    ]);
    expect(saveFilledAnswer.mock.calls.filter((c) => c[1] === 'q2')).toEqual([['form-1', 'q2', { text: 'q2-v' }]]);
  });

  it('an answer tapped while another is saving does not make a clean save show "Not saved"', async () => {
    // Both saves are held open, so the moment between q1's answer and q2's can be seen.
    const held: ((v: typeof OK) => void)[] = [];
    saveFilledAnswer.mockImplementation(() => new Promise((r) => held.push(r)));
    const seen: string[] = [];
    await tap('answer q1');
    seen.push(status());
    await tap('answer q2');
    seen.push(status());
    held[0]!(OK);
    await settle();
    seen.push(status());
    await eventually(() => expect(held).toHaveLength(2)); // q2's save is out
    held[1]!(OK);
    await settle();
    seen.push(status());
    expect(seen.join(' | ')).not.toMatch(/Not saved/);
    await eventually(() => expect(status()).toBe('Saved'));
    expect(saveFilledAnswer).toHaveBeenCalledWith('form-1', 'q2', { text: 'q2-v' });
  });

  it('Keep draft sends unsaved answers first and stays on the form while one is still missing', async () => {
    saveFilledAnswer.mockResolvedValue(FAIL);
    await tap('answer q1');
    await clickText('Back'); // Back on section 1 asks "Leave this form?"
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Keep draft')!.click());
    await eventually(() => expect(saveFilledAnswer).toHaveBeenCalledTimes(2));
    await settle();
    expect(push).not.toHaveBeenCalled();
    await eventually(() => expect(status()).toMatch(/Not saved/));
    expect(alertCodes()).toContain('form_save_failed');
  });

  it('Keep draft leaves once the retried answer is in', async () => {
    saveFilledAnswer.mockResolvedValueOnce(FAIL).mockResolvedValue(OK);
    await tap('answer q1');
    await clickText('Back'); // Back on section 1 asks "Leave this form?"
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Keep draft')!.click());
    await eventually(() => expect(push).toHaveBeenCalledWith('/assessments/forms'));
    expect(saveFilledAnswer).toHaveBeenLastCalledWith('form-1', 'q1', { text: 'q1-v' });
  });

  it('"…" › Keep draft also sends unsaved answers first and stays while one is still missing', async () => {
    saveFilledAnswer.mockResolvedValue(FAIL);
    await tap('answer q1');
    await tap('Form options');
    await clickText('Keep draft');
    await eventually(() => expect(saveFilledAnswer).toHaveBeenCalledTimes(2));
    await eventually(() => expect(status()).toMatch(/Not saved/));
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it('"…" › Keep draft leaves once the retried answer is in', async () => {
    saveFilledAnswer.mockResolvedValueOnce(FAIL).mockResolvedValue(OK);
    await tap('answer q1');
    await tap('Form options');
    await clickText('Keep draft');
    await eventually(() => expect(push).toHaveBeenCalledWith('/assessments/forms'));
    expect(saveFilledAnswer).toHaveBeenLastCalledWith('form-1', 'q1', { text: 'q1-v' });
  });

  it('a thrown save counts as failed too and is sent again', async () => {
    saveFilledAnswer.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(OK);
    await tap('answer q1');
    await eventually(() => expect(status()).toMatch(/Not saved/));
    await tap('answer q2');
    await eventually(() => expect(status()).toBe('Saved'));
  });

  it('Mark complete does not complete while an answer is unsaved; it does once the retry is in', async () => {
    saveFilledAnswer.mockResolvedValue(FAIL);
    await tap('answer q1');
    await markComplete();
    await eventually(() => expect(saveFilledAnswer).toHaveBeenCalledTimes(2)); // tried again on Mark complete
    expect(completeFilledForm).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    await eventually(() => expect(status()).toMatch(/Not saved/));
    expect(alertCodes()).toContain('form_save_failed');

    saveFilledAnswer.mockResolvedValue(OK);
    await markComplete();
    await eventually(() => expect(completeFilledForm).toHaveBeenCalledTimes(1));
    expect(saveFilledAnswer).toHaveBeenLastCalledWith('form-1', 'q1', { text: 'q1-v' });
    await eventually(() => expect(push).toHaveBeenCalledWith('/clients/c1/forms/form-1'));
  });
});

// Safari (iPad and Mac) never focuses a tapped button: focus goes to the nearest focusable element around it (the page's
// <main tabindex="-1">), or nowhere, before the click. The "…" menu must still be there for the click (29 Dec).
describe('FillView: the "…" menu under Safari focus', () => {
  const menu = () => host.querySelector('[role="menu"][aria-label="Form options"]');
  const blurTo = (to: Element | null) => act(() => void document.activeElement!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to })));

  it.each(['nowhere', 'the focusable page around it'])('stays open when its focused item blurs to %s', async (to) => {
    host.tabIndex = -1;
    await tap('Form options');
    blurTo(to === 'nowhere' ? null : host);
    expect(menu()).not.toBeNull();
  });

  it('tabbing out to another control closes it', async () => {
    const other = document.createElement('button');
    document.body.append(other);
    await tap('Form options');
    act(() => other.focus());
    expect(menu()).toBeNull();
    other.remove();
  });
});
