// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Home's "Run an Assessment" card (MJ approved the drawing 23 Dec 2026): Dynamic | Questionnaire switch, the form box, Start.
// The Assessments page's card has no `forms` and must stay exactly as it was.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
const startFilledForm = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('./actions', () => ({ retestDefaultKeys: vi.fn() }));
vi.mock('./forms/filled/actions', () => ({ startFilledForm: (...a: unknown[]): unknown => startFilledForm(...a) }));
vi.mock('../clients/[clientId]/assessments/start-dialog', () => ({ StartDialog: ({ client }: { client: { name: string } }) => <div data-testid="start-dialog">{client.name}</div> }));

const { RunHero } = await import('./run-hero');

const FORMS = [
  { id: 'f1', name: 'Assessment Questionnaire', outline: '4 sections' },
  { id: 'f2', name: 'Newer form', outline: '1 section' },
];
const CLIENT = { id: 'c1', firstName: 'Ana', lastName: 'Lopez', status: 'Initial due', next: { kind: 'new', slot: 'initial', newCycle: true } as never, currentCycleId: null };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  push.mockReset();
  startFilledForm.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (forms = FORMS) => act(() => root.render(<RunHero clients={[CLIENT]} library={[]} templates={[]} forms={forms} />));
const tab = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent === name)!;
const start = () => host.querySelector<HTMLButtonElement>('[data-testid="run-hero-start"]')!;
const lead = () => host.querySelector('[data-testid="home-card-lead"]')!.textContent;
const type = (value: string) =>
  act(() => {
    const input = host.querySelector<HTMLInputElement>('[data-testid="run-hero-input"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe("Home's Run an Assessment card", () => {
  it('opens on Dynamic: the drawn title and line, Start with its arrow, no form box', () => {
    render();
    expect(host.querySelector('h2')!.textContent).toBe('Run an Assessment');
    expect(tab('Dynamic').getAttribute('aria-selected')).toBe('true');
    expect(tab('Questionnaire').getAttribute('aria-selected')).toBe('false');
    expect(lead()).toBe('Movement · Imbalances · Exercise recommendations');
    expect(host.querySelector('[data-testid="home-form-box"]')).toBeNull();
    expect(start().textContent).toBe('Start');
    expect(start().querySelectorAll('svg')).toHaveLength(2);
    expect(start().getAttribute('aria-disabled')).toBeNull();
  });

  it('Dynamic works as today: Start with a typed name opens the assessment dialog for a new person', async () => {
    render();
    type('Sam Walker');
    await act(() => { start().click(); return Promise.resolve(); });
    expect(host.querySelector('[data-testid="start-dialog"]')!.textContent).toBe('Sam Walker');
    expect(startFilledForm).not.toHaveBeenCalled();
  });

  it('Questionnaire with 2 or more forms: the first form is already chosen, and the line says to pick one', () => {
    render();
    act(() => tab('Questionnaire').click());
    expect(tab('Questionnaire').getAttribute('aria-selected')).toBe('true');
    expect(lead()).toBe('Pick a form, then choose who it’s for.');
    const select = host.querySelector<HTMLSelectElement>('[data-testid="home-form-box"] select')!;
    expect(select.value).toBe('f1');
    expect([...select.options].map((o) => o.textContent)).toEqual(['Assessment Questionnaire', 'Newer form']);
    expect(host.querySelector('[data-testid="home-form-box"]')!.textContent).toContain('Form');
  });

  it("Questionnaire Start is today's Fill in myself: starts the chosen form for a typed new person, then opens it", async () => {
    startFilledForm.mockResolvedValue({ ok: true, id: 'filled-9' });
    render();
    act(() => tab('Questionnaire').click());
    const select = host.querySelector<HTMLSelectElement>('select')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'f2');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    type('Sam Walker');
    await act(() => { start().click(); return Promise.resolve(); });
    expect(startFilledForm).toHaveBeenCalledWith('f2', { personName: 'Sam Walker' });
    expect(push).toHaveBeenCalledWith('/assessments/forms/filled/filled-9');
  });

  it('Questionnaire Start for an exact client name starts the form for that client', async () => {
    startFilledForm.mockResolvedValue({ ok: true, id: 'filled-1' });
    render();
    act(() => tab('Questionnaire').click());
    type('Ana Lopez');
    await act(() => { start().click(); return Promise.resolve(); });
    expect(startFilledForm).toHaveBeenCalledWith('f1', { clientId: 'c1' });
  });

  it('exactly one form: its name sits in the same box with no arrow, a line says what to do, Start works', () => {
    render([FORMS[0]!]);
    act(() => tab('Questionnaire').click());
    expect(lead()).toBe('Fill in this form with a client or someone new.');
    const box = host.querySelector('[data-testid="home-form-box"]')!;
    expect(box.querySelector('select')).toBeNull();
    expect(box.textContent).toContain('Assessment Questionnaire');
    expect(box.querySelector('svg')).toBeNull();
    expect(start().getAttribute('aria-disabled')).toBeNull();
  });

  it('no forms yet: one line with a link to Forms, no form box, Start dimmed', () => {
    render([]);
    act(() => tab('Questionnaire').click());
    expect(lead()).toBe('No forms yet. Add one in Forms.');
    expect(host.querySelector('[data-testid="home-card-lead"] a')!.getAttribute('href')).toBe('/assessments/forms');
    expect(host.querySelector('[data-testid="home-form-box"]')).toBeNull();
    expect(start().getAttribute('aria-disabled')).toBe('true');
    expect(start().querySelectorAll('svg')).toHaveLength(2);
  });

  it('switching back to Dynamic restores its line and Start', () => {
    render();
    act(() => tab('Questionnaire').click());
    act(() => tab('Dynamic').click());
    expect(lead()).toBe('Movement · Imbalances · Exercise recommendations');
    expect(host.querySelector('[data-testid="home-form-box"]')).toBeNull();
  });
});

describe("the Assessments page's card stays unchanged", () => {
  it('its whole markup is byte for byte what origin/main rendered (baseline file)', () => {
    const out = renderToStaticMarkup(<RunHero clients={[{ ...CLIENT }]} library={[]} templates={[]} />);
    // React's generated ids (_R_19_) count up across the renders in a file, so they are compared by shape only.
    const ids = (h: string) => h.replace(/_R_[0-9a-z]+_/g, '_R_');
    expect(ids(out)).toBe(ids(readFileSync(join(__dirname, 'run-assessments-card.baseline.html'), 'utf8')));
  });

  it('RunAssessment (the Assessments page) does not pass forms', () => {
    const src = readFileSync(join(__dirname, 'run-assessment.tsx'), 'utf8');
    expect(src).toContain('library={library} templates={templates} />');
    expect(src).not.toContain('forms=');
  });
});

describe('Home passes the forms to the card', () => {
  const read = (p: string) => readFileSync(join(__dirname, p), 'utf8');
  it('the live Home (HomeV2) and the older shell both pass forms, the failed flag and a retry', () => {
    const v2 = read('../../(coach-shell)/home/v2/home-v2.tsx');
    expect(v2).toMatch(/<RunHero [^>]*forms=\{data\.forms\} formsFailed=\{data\.formsFailed\} onRetry=\{onReload\}/);
    const shell = read('../../(coach-shell)/home/home-shell.tsx');
    expect(shell).toMatch(/<RunHero [^>]*forms=\{home\.forms\} formsFailed=\{home\.formsFailed\} onRetry=\{reload\}/);
  });
});

describe('forms that cannot be opened and forms that failed to load', () => {
  const BAD = { id: 'fx', name: 'Newer form', outline: null };
  it('a form with no outline (saved by a newer version) is never offered or the default', () => {
    render([BAD, { id: 'f1', name: 'Assessment Questionnaire', outline: '4 sections' }, { id: 'f2', name: 'Other', outline: '1 section' }]);
    act(() => tab('Questionnaire').click());
    const select = host.querySelector<HTMLSelectElement>('select')!;
    expect(select.value).toBe('f1');
    expect([...select.options].map((o) => o.value)).toEqual(['f1', 'f2']);
  });

  it('only unopenable forms counts as no forms yet', () => {
    render([BAD]);
    act(() => tab('Questionnaire').click());
    expect(lead()).toBe('No forms yet. Add one in Forms.');
  });

  it('a failed forms load says so with Retry, never "No forms yet", and Start is dimmed', () => {
    const retry = vi.fn();
    act(() => root.render(<RunHero clients={[CLIENT]} library={[]} templates={[]} forms={[]} formsFailed onRetry={retry} />));
    act(() => tab('Questionnaire').click());
    expect(host.textContent).not.toContain('No forms yet');
    expect(host.querySelector('[role="alert"]')!.getAttribute('data-error-code')).toBe('forms_load_failed');
    expect(start().getAttribute('aria-disabled')).toBe('true');
    const btn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!;
    act(() => btn.click());
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe('the switch and Start', () => {
  const key = (el: Element, k: string) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    });
  const tap = () =>
    act(() => {
      start().click();
      return Promise.resolve();
    });

  it('arrow keys move between the sides (focus follows) and only the chosen side is in the tab order', () => {
    render();
    expect(tab('Dynamic').tabIndex).toBe(0);
    expect(tab('Questionnaire').tabIndex).toBe(-1);
    key(tab('Dynamic'), 'ArrowRight');
    expect(tab('Questionnaire').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('Questionnaire'));
    expect(tab('Questionnaire').tabIndex).toBe(0);
    key(tab('Questionnaire'), 'ArrowLeft');
    expect(tab('Dynamic').getAttribute('aria-selected')).toBe('true');
    key(tab('Dynamic'), 'End');
    expect(tab('Questionnaire').getAttribute('aria-selected')).toBe('true');
  });

  it('the changed line is announced (polite live region)', () => {
    render();
    expect(host.querySelector('[data-testid="home-card-lead"]')!.getAttribute('aria-live')).toBe('polite');
  });

  it('Start with no name puts the cursor in the box and starts nothing', async () => {
    render();
    act(() => tab('Questionnaire').click());
    await tap();
    expect(document.activeElement).toBe(host.querySelector('[data-testid="run-hero-input"]'));
    expect(startFilledForm).not.toHaveBeenCalled();
  });

  it('a failed start shows the error and stays on Home; changing the name clears it', async () => {
    startFilledForm.mockResolvedValue({ ok: false, code: 'form_save_failed' });
    render();
    act(() => tab('Questionnaire').click());
    type('Sam Walker');
    await tap();
    expect(host.querySelector('[role="alert"]')!.getAttribute('data-error-code')).toBe('form_save_failed');
    expect(push).not.toHaveBeenCalled();
    type('Sam Walke');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('switching side clears the error', async () => {
    startFilledForm.mockResolvedValue({ ok: false, code: 'form_save_failed' });
    render();
    act(() => tab('Questionnaire').click());
    type('Sam Walker');
    await tap();
    act(() => tab('Dynamic').click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('a second tap while the first is starting does not start the form twice', async () => {
    let done: (v: unknown) => void = () => {};
    startFilledForm.mockReturnValue(new Promise((r) => (done = r)));
    render();
    act(() => tab('Questionnaire').click());
    type('Sam Walker');
    await act(() => {
      start().click();
      start().click();
      return Promise.resolve();
    });
    expect(startFilledForm).toHaveBeenCalledTimes(1);
    await act(() => {
      done({ ok: true, id: 'filled-2' });
      return Promise.resolve();
    });
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('the sides are locked while the form is starting, so it opens from the side it was started on', async () => {
    let done: (v: unknown) => void = () => {};
    startFilledForm.mockReturnValue(new Promise((r) => (done = r)));
    render();
    act(() => tab('Questionnaire').click());
    type('Sam Walker');
    await tap();
    expect(tab('Dynamic').disabled).toBe(true);
    // The tabs are locked while it starts: a click and the arrow keys do nothing, so the form opens on the side it was started from.
    act(() => tab('Dynamic').click());
    key(tab('Questionnaire'), 'ArrowLeft');
    expect(tab('Questionnaire').getAttribute('aria-selected')).toBe('true');
    await act(() => {
      done({ ok: true, id: 'filled-3' });
      return Promise.resolve();
    });
    expect(push).toHaveBeenCalledWith('/assessments/forms/filled/filled-3');
  });

  it('a client picked from the list starts the form for that client', async () => {
    startFilledForm.mockResolvedValue({ ok: true, id: 'filled-4' });
    render();
    act(() => tab('Questionnaire').click());
    type('Ana');
    const option = host.querySelector<HTMLElement>('[role="option"]')!;
    expect(option.textContent).toContain('Ana Lopez');
    act(() => option.click());
    await tap();
    expect(startFilledForm).toHaveBeenCalledWith('f1', { clientId: 'c1' });
  });
});

// Sizes copied from the drawing's card.css (23 Dec). Each row: the CSS rule of the code, and what the drawing says.
describe('sizes match the drawing (card.css)', () => {
  const css = readFileSync(join(__dirname, 'assessments.module.css'), 'utf8');
  const rule = (sel: string) => {
    const i = css.indexOf(`${sel} {`);
    expect(i, sel).toBeGreaterThanOrEqual(0);
    return css.slice(i, css.indexOf('}', i));
  };
  const cases: Array<[string, string, string]> = [
    ['.heroHome', 'border: 2px solid var(--ct-primary)', 'card: 2px primary border'],
    ['.heroHome', 'padding: 16px 20px', 'card padding 16 / 20'],
    ['.heroHome', 'gap: 12px', 'card gap 12'],
    ['.heroHome', 'background: var(--ct-card)', 'card fill'],
    ['.homeSeg', 'height: 44px', 'switch 44 high'],
    ['.homeSeg::after', 'border: 1.5px solid var(--ct-line)', 'switch 1.5px line (drawn over the 44px tabs)'],
    ['.homeSeg button', 'padding: 0 22px', 'switch parts padded 22'],
    ['.homeSeg button', 'gap: 11px', 'icon to word 11'],
    ['.homeSeg button', 'font-size: 15px', 'switch text 15/800'],
    ['.homeSeg svg', 'width: 24px', 'switch icon 24'],
    ['.homeTile', 'width: 46px', 'tile 46'],
    ['.homeTile', 'border-radius: 12px', 'tile radius 12'],
    ['.homeTile svg', 'width: 36px', 'tile icon 36'],
    ['.homeHd', 'gap: 17px', 'tile to line 17'],
    ['.homeVl', 'height: 36px', 'thin line 36'],
    ['.homeTitle', 'font-size: 22px', 'title 22/26'],
    ['.homeLead', 'font-size: 15px', 'line 15/20'],
    ['.homeField input', 'height: 44px', 'name box 44'],
    ['.homeFbox', 'height: 44px', 'form box 44'],
    ['.homeFbox', 'gap: 20px', 'form box gap 20'],
    ['.homeFbox', 'padding: 0 14px 0 20px', 'form box padding'],
    ['.homeFbox .homeDv', 'height: 26px', 'divider 26'],
    ['.homeStart', 'min-width: 165px', 'Start 165 wide'],
    ['.homeStart', 'min-height: 44px', 'Start 44 high'],
    ['.homeStart svg', 'width: 24px', 'Start icons 24'],
  ];
  it.each(cases)('%s has %s (%s)', (sel, decl) => {
    expect(rule(sel)).toContain(decl);
  });
});
