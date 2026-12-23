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
  { id: 'f1', name: 'Assessment Questionnaire' },
  { id: 'f2', name: 'Newer form' },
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
  it('without forms there is no switch, no form box, and the old words and Start icon', () => {
    const out = renderToStaticMarkup(<RunHero clients={[]} library={[]} templates={[]} />);
    expect(out).not.toContain('role="tablist"');
    expect(out).not.toContain('home-form-box');
    expect(out).toContain('Run an assessment');
    expect(out).toContain('Start assessment');
  });

  it('RunAssessment (the Assessments page) does not pass forms', () => {
    const src = readFileSync(join(__dirname, 'run-assessment.tsx'), 'utf8');
    expect(src).toContain("library={library} templates={templates} />");
    expect(src).not.toContain('forms=');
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
    ['.homeSeg', 'border: 1.5px solid var(--ct-line)', 'switch 1.5px line'],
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
