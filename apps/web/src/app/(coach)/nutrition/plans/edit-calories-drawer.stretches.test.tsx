// @vitest-environment jsdom
import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TempGoalRow, TempGoalsData } from '@/lib/temp-goals';
import { saveTargets } from '../../clients/[clientId]/food-tab/actions';
import { endTempGoal, loadTempGoals, saveTempGoal } from '../../clients/[clientId]/nutrition-tab/temp-goal-actions';
import { EditCaloriesDrawer } from './edit-calories-drawer';

vi.mock('../../clients/[clientId]/food-tab/actions', () => ({ saveTargets: vi.fn(() => Promise.resolve({ ok: true })) }));
vi.mock('../../clients/[clientId]/nutrition-tab/temp-goal-actions', () => ({ loadTempGoals: vi.fn(), saveTempGoal: vi.fn(), endTempGoal: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement | null = null;
const changed = vi.fn();
const row = (over: Partial<TempGoalRow> = {}): TempGoalRow => ({ id: 'h', startsOn: '2026-12-28', endsOn: '2027-01-10', label: 'Holiday', targets: { calories: 2300, protein: 120, carbs: 200, fat: 60 }, plan: { pattern: 'linear' }, ...over });
const data = (over: Partial<TempGoalsData> = {}): TempGoalsData => ({ today: '2026-12-22', rows: [], floor: 1200, base: { calories: 1900, protein: 120, carbs: 200, fat: 60 }, plan: { pattern: 'linear' }, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadTempGoals).mockResolvedValue({ ok: true, data: data() });
  vi.mocked(saveTempGoal).mockResolvedValue({ ok: true, id: 'n', floor: 1200, underMinimum: false });
  vi.mocked(endTempGoal).mockResolvedValue({ ok: true, stillToday: null });
});
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

async function mount(d: TempGoalsData = data(), stretchId: string | null = null) {
  vi.mocked(loadTempGoals).mockResolvedValue({ ok: true, data: d });
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<EditCaloriesDrawer clientId="c1" firstName="Priya" goal={1900} protein={120} carbs={200} fat={60} figures={null} weekly={{ pattern: 'Linear', caption: null }} stretchId={stretchId} onStretchesChanged={changed} onSaved={() => {}} onClose={() => {}} />);
    await Promise.resolve();
  });
}
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
const click = (id: string) => act(async () => { el(id)!.click(); await Promise.resolve(); });
const type = (id: string, value: string) =>
  act(() => {
    const e = el(id)!;
    Object.getOwnPropertyDescriptor(e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(e, value);
    e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
const val = (id: string) => el<HTMLInputElement>(id)!.value;
const off = (id: string) => el<HTMLButtonElement>(id)!.disabled || el(id)!.getAttribute('aria-disabled') === 'true';

describe('Applies to', () => {
  it('opens on Every week, with no list when nothing is planned', async () => {
    await mount();
    expect(el('goal-input')).not.toBeNull();
    expect(el('stretch-from')).toBeNull();
    expect(el('coming-up')).toBeNull();
  });
  it('saves a new stretch: two weeks from today, then back to Every week', async () => {
    await mount();
    await click('applies-some');
    expect([val('stretch-from'), val('stretch-to'), el('stretch-length')!.textContent]).toEqual(['2026-12-22', '2027-01-04', '14 days']);
    expect(text()).toContain('Up to 4 weeks, starting from today (22 Dec) or later.');
    expect(text()).toContain('Back to normal on 5 Jan by itself. Nothing to undo. Priya’s normal goal (1,900) and week plan are not changed, so there is no reset notice.');
    expect(off('stretch-save')).toBe(true);
    type('stretch-goal', '2300');
    type('stretch-label', 'Holiday');
    expect(el('stretch-save')!.textContent).toBe('Save for these 2 weeks');
    await click('stretch-save');
    expect(saveTempGoal).toHaveBeenCalledWith({ clientId: 'c1', id: null, startsOn: '2026-12-22', endsOn: '2027-01-04', calories: 2300, label: 'Holiday', plan: { pattern: 'linear' } });
    expect(saveTargets).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledOnce();
    expect(el('goal-input')).not.toBeNull();
  });
  it('moving From keeps the length; more than 4 weeks cannot be saved', async () => {
    await mount();
    await click('applies-some');
    type('stretch-goal', '2300');
    type('stretch-from', '2026-12-24');
    expect(val('stretch-to')).toBe('2027-01-06');
    type('stretch-to', '2027-01-21');
    expect(off('stretch-save')).toBe(true);
  });
  it('a new stretch starts after the ones in the way', async () => {
    await mount(data({ rows: [row()] }));
    await click('applies-some');
    expect([val('stretch-from'), val('stretch-to')]).toEqual(['2027-01-11', '2027-01-24']);
  });
  it('Save on Every week never throws away a typed stretch', async () => {
    await mount();
    await click('applies-some');
    type('stretch-goal', '2300');
    await click('applies-every');
    type('goal-input', '1950');
    await click('goal-save');
    expect(saveTargets).toHaveBeenCalledOnce();
    expect(val('stretch-goal')).toBe('2300');
  });
});

describe('warnings and refusals', () => {
  it('a zigzag whose low day is under the minimum warns but can be saved', async () => {
    await mount(data({ plan: { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 100, fat: 0 } } }));
    await click('applies-some');
    type('stretch-goal', '1300');
    expect(el('stretch-plan-caption')!.textContent).toBe('Zigzag · High days Sat + Sun');
    expect(el('stretch-warning')!.textContent).toBe('Below the recommended minimum of 1,200 kcal a day. You can still save it.');
    expect(off('stretch-save')).toBe(false);
    type('stretch-plan', 'linear');
    expect(el('stretch-warning')).toBeNull();
  });
  it('an overlap is named, blocks Save and hides the list', async () => {
    await mount(data({ rows: [row()] }));
    await click('applies-some');
    type('stretch-goal', '2300');
    type('stretch-from', '2026-12-24');
    expect(text()).toContain('These dates overlap another stretch. 24 Dec – 6 Jan clashes with Holiday (28 Dec – 10 Jan). Change the dates, or edit that one.');
    expect(off('stretch-save')).toBe(true);
    expect(el('coming-up')).toBeNull();
  });
  it('dates the database refuses give a clear message and keep what was typed', async () => {
    vi.mocked(saveTempGoal).mockResolvedValue({ ok: false, code: 'temp_goal_bad_date' });
    await mount();
    await click('applies-some');
    type('stretch-goal', '2300');
    await click('stretch-save');
    expect(text()).toContain("Pick dates from this client's today on, up to 4 weeks.");
    expect(val('stretch-goal')).toBe('2300');
    expect(off('stretch-save')).toBe(false);
  });
  it("shows the database's own minimum when the screen had not warned", async () => {
    vi.mocked(saveTempGoal).mockResolvedValue({ ok: true, id: 'n', floor: 1500, underMinimum: true });
    await mount();
    await click('applies-some');
    type('stretch-goal', '1400');
    await click('stretch-save');
    expect(text()).toContain('Below the recommended minimum of 1,500 kcal a day.');
  });
  it('a failed read says so and can be tried again', async () => {
    vi.mocked(loadTempGoals).mockResolvedValue({ ok: false, code: 'temp_goals_load_failed' });
    await mount();
    vi.mocked(loadTempGoals).mockResolvedValue({ ok: false, code: 'temp_goals_load_failed' });
    await click('applies-some');
    expect(el('stretch-save')!.textContent).toContain('Save');
    expect(off('stretch-save')).toBe(true);
  });
});

describe('Coming up', () => {
  it('Edit opens that stretch and saves over it', async () => {
    await mount(data({ rows: [row()] }));
    expect(el('stretch-row')!.textContent).toContain('Holiday\u00a0· 28\u00a0Dec\u00a0– 10\u00a0Jan\u00a0· 2,300\u00a0kcal');
    await click('stretch-edit');
    expect([val('stretch-from'), val('stretch-label'), val('stretch-goal')]).toEqual(['2026-12-28', 'Holiday', '2,300']);
    type('stretch-goal', '2400');
    await click('stretch-save');
    expect(saveTempGoal).toHaveBeenCalledWith(expect.objectContaining({ id: 'h', calories: 2400 }));
  });
  it('a started stretch can only be shortened', async () => {
    await mount(data({ rows: [row({ startsOn: '2026-12-20', endsOn: '2027-01-02' })] }));
    expect(text()).toContain('Started. Past days keep their numbers.');
    expect(el('stretch-edit')!.textContent).toBe('Shorten');
    await click('stretch-edit');
    for (const id of ['stretch-from', 'stretch-label', 'stretch-goal', 'stretch-plan']) expect(el<HTMLInputElement>(id)!.disabled).toBe(true);
    expect(off('stretch-save')).toBe(true); // nothing shortened yet
    type('stretch-to', '2027-01-05');
    expect(off('stretch-save')).toBe(true); // longer is refused
    type('stretch-to', '2026-12-26');
    await click('stretch-save');
    expect(endTempGoal).toHaveBeenCalledWith('c1', 'h', '2026-12-26');
    expect(saveTempGoal).not.toHaveBeenCalled();
  });
  it('Remove asks first; Keep changes nothing', async () => {
    await mount(data({ rows: [row()] }));
    await click('stretch-remove');
    expect(text()).toContain('Remove Holiday?');
    await click('stretch-remove-no');
    expect(endTempGoal).not.toHaveBeenCalled();
    await click('stretch-remove');
    vi.mocked(loadTempGoals).mockResolvedValue({ ok: true, data: data() });
    await click('stretch-remove-yes');
    expect(endTempGoal).toHaveBeenCalledWith('c1', 'h', null);
    expect(el('coming-up')).toBeNull();
  });
  it('a removal that leaves today live says when the normal goal is back', async () => {
    vi.mocked(endTempGoal).mockResolvedValue({ ok: true, stillToday: '2026-12-22' });
    await mount(data({ rows: [row({ startsOn: '2026-12-20', endsOn: '2027-01-02' })] }));
    await click('stretch-remove');
    await click('stretch-remove-yes');
    expect(el('stretch-note')!.textContent).toBe('Holiday ends on 22 Dec. Priya’s time zone isn’t known, so that day keeps its 2,300 kcal. The normal goal is back on 23 Dec.');
  });
  it('"Only some weeks" starts a new stretch when an opened edit was not changed', async () => {
    await mount(data({ rows: [row()] }));
    await click('stretch-edit');
    expect(el('stretch-changing')!.textContent).toBe('Changing Holiday');
    await click('applies-every');
    await click('applies-some');
    expect(el('stretch-changing')).toBeNull();
    expect([val('stretch-from'), val('stretch-label'), val('stretch-goal')]).toEqual(['2027-01-11', '', '']);
    type('stretch-goal', '2100');
    await click('stretch-save');
    expect(saveTempGoal).toHaveBeenCalledWith(expect.objectContaining({ id: null, startsOn: '2027-01-11' }));
  });
  it('typed changes to an edit are kept, and the form says which stretch it is changing', async () => {
    await mount(data({ rows: [row()] }));
    await click('stretch-edit');
    type('stretch-goal', '2250');
    await click('applies-every');
    await click('applies-some');
    expect(val('stretch-goal')).toBe('2250');
    expect(el('stretch-changing')!.textContent).toBe('Changing Holiday');
    await click('stretch-save');
    expect(saveTempGoal).toHaveBeenCalledWith(expect.objectContaining({ id: 'h', calories: 2250 }));
  });
  it('a new stretch that is half typed is kept too, and is not called a change', async () => {
    await mount(data({ rows: [row()] }));
    await click('applies-some');
    type('stretch-goal', '2100');
    await click('applies-every');
    await click('applies-some');
    expect(val('stretch-goal')).toBe('2100');
    expect(el('stretch-changing')).toBeNull();
  });
  it('a started stretch opened from the Energy card: "Only some weeks" adds another one', async () => {
    await mount(data({ rows: [row({ startsOn: '2026-12-20', endsOn: '2027-01-02' })] }), 'h');
    expect(el('stretch-changing')!.textContent).toBe('Changing Holiday');
    expect(el<HTMLInputElement>('stretch-from')!.disabled).toBe(true);
    await click('applies-some');
    expect(el('stretch-changing')).toBeNull();
    expect(el<HTMLInputElement>('stretch-from')!.disabled).toBe(false);
    expect(val('stretch-from')).toBe('2027-01-03');
  });
  it('opens straight on one stretch from the Energy card; on the list when it is gone', async () => {
    await mount(data({ rows: [row()] }), 'h');
    expect(val('stretch-from')).toBe('2026-12-28');
    act(() => root!.unmount());
    host!.remove();
    await mount(data(), 'gone');
    expect(el('stretch-from')).toBeNull();
    expect(el('goal-input')).not.toBeNull();
  });
});

describe('a late second answer', () => {
  it('never puts back what the coach already changed', async () => {
    const answers: ((d: TempGoalsData) => void)[] = [];
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
    vi.mocked(loadTempGoals).mockImplementation(() => new Promise((done) => { answers.push((d) => done({ ok: true, data: d })); }));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const started = data({ rows: [row({ startsOn: '2026-12-20', endsOn: '2026-12-28' })] });
    await act(async () => {
      root!.render(<StrictMode><EditCaloriesDrawer clientId="c1" firstName="Priya" goal={1900} protein={120} carbs={200} fat={60} figures={null} weekly={{ pattern: 'Linear', caption: null }} stretchId="h" onStretchesChanged={changed} onSaved={() => {}} onClose={() => {}} /></StrictMode>);
      await Promise.resolve();
    });
    expect(answers).toHaveLength(2);
    await act(async () => { answers[0]!(started); await Promise.resolve(); });
    type('stretch-to', '2026-12-24');
    await act(async () => { answers[1]!(started); await Promise.resolve(); });
    expect(val('stretch-to')).toBe('2026-12-24');
    expect(off('stretch-save')).toBe(false);
  });
});
