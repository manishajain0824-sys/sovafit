// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantSwitchWords, type SettingsFacts } from '@caltracker/shared';
import { JORDAN, JORDAN_E, SAM, TODAY } from '@/lib/sova/eval/fixtures';
import { EVEN, fakeSettingsReads, settingsFacts, settingsStep } from '@/lib/sova/eval/settings-fixtures';
import type { SettingsInput, SettingsReads, SettingsStep, SettingsWish } from '@/lib/sova/settings';

const rpc = vi.fn();
const askSova = vi.fn();
/** What the settings card reads; a test changes it. */
let reads: SettingsReads;
vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
vi.mock('@/lib/supabase/client', () => {
  const client = { rpc: (...a: unknown[]) => rpc(...a) as unknown, functions: { invoke: () => Promise.resolve({ data: null, error: null }) } };
  return { createBrowserSupabase: () => client };
});
vi.mock('next/link', () => ({
  default: ({ href, children, className, onClick }: { href: string; children: React.ReactNode; className?: string; onClick?: (e: React.MouseEvent) => void }) => (
    <a href={href} className={className} onClick={(e) => { onClick?.(e); e.preventDefault(); }}>{children}</a>
  ),
}));
vi.mock('@/lib/sova/loop', () => ({ askSova: (...a: unknown[]) => askSova(...a) as unknown, emptyThread: () => ({ turns: [], clients: [], clientText: false }) }));
vi.mock('@/lib/sova/reads', () => ({ supabaseReads: () => ({ clients: () => Promise.resolve([JORDAN, JORDAN_E, SAM]) }) }));
vi.mock('@/lib/sova/workout-reads', () => ({ supabaseWorkoutReads: () => ({ planned: () => Promise.resolve([]), lastTrained: () => Promise.resolve(new Map()) }) }));
vi.mock('@/lib/sova/settings-reads', () => ({ supabaseSettingsReads: () => ({ facts: (id: string) => reads.facts(id), lastTrained: () => reads.lastTrained() }) }));

import { DraftOwner } from '@/lib/use-page-draft';
import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const onClose = vi.fn();
let host: HTMLDivElement;
let root: Root;

const flush = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const text = () => host.textContent ?? '';
const cards = () => [...host.querySelectorAll('fieldset[aria-label]')] as HTMLFieldSetElement[];
const button = (label: string) => [...host.querySelectorAll('button')].filter((b) => b.textContent === label && !b.matches(':disabled')).at(-1);
const tap = async (label: string) => {
  const b = button(label) ?? [...host.querySelectorAll('button')].filter((x) => x.textContent?.startsWith(label) && !x.matches(':disabled')).at(-1);
  if (!b) throw new Error(`no button "${label}" in: ${text()}`);
  act(() => b.click());
  await flush();
};
const setValue = (el: HTMLInputElement, value: string) => {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the element below
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const say = async (words: string) => {
  setValue(host.querySelector<HTMLInputElement>('input[aria-label="Ask Sova"]')!, words);
  act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await flush();
};
const answer = (settings: SettingsStep) => askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: [], views: [], read: [JORDAN.id], card: null, error: null, settings } });
const online = (on: boolean) => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => on });
  act(() => void window.dispatchEvent(new Event(on ? 'online' : 'offline')));
};
const DAILY: SettingsWish = { kind: 'calories', calories: 2200 };
const TRIP: SettingsWish = { kind: 'temporary', calories: 2400, start: '2027-01-11', end: '2027-01-17' };
const open = async (wish: SettingsWish = DAILY, facts: SettingsFacts = settingsFacts()) => {
  reads = fakeSettingsReads(facts);
  answer(await settingsStep(wish, facts));
  await say('Change Jordan’s target');
};
const writes = () => rpc.mock.calls.filter((c) => String(c[0]).startsWith('assistant_set_'));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00`) });
  for (const f of [rpc, askSova, onClose]) f.mockReset();
  reads = fakeSettingsReads();
  rpc.mockResolvedValue({ data: { status: 'saved' }, error: null });
  Element.prototype.scrollTo = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DraftOwner userId="0c000000-0000-4000-8000-000000000009"><SovaPanel open workspaceId={WS} units="kg" onClose={onClose} /></DraftOwner>));
  await flush();
});
afterEach(() => {
  online(true);
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('the card', () => {
  it('shows what the change touches, and only Confirm saves it, once', async () => {
    await open();
    for (const w of ['Check it, then press Confirm.', 'Change a nutrition target', 'Jordan Park', 'Daily calories, from today', 'Protein, carbs and fat grams stay the same.', 'averages 2,200.', 'Now2,000 kcal', 'New2,200 kcal', 'Jordan will see the new target.']) expect(text()).toContain(w);
    expect(writes()).toHaveLength(0);
    await tap('Confirm');
    expect(writes()).toEqual([['assistant_set_calories', { p_workspace: WS, p_client: JORDAN.id, p_mark: 'mark-1', p_checked: false, p_calories: 2200 }]]);
    expect(text()).toContain('Jordan’s daily target is now 2,200 kcal.');
    expect(cards()[0]!.disabled).toBe(true);
    expect(cards()[0]!.textContent).toContain('Confirmed');
    expect(host.querySelector(`a[href*="${JORDAN.id}"]`)?.textContent).toContain('Jordan’s nutrition');
  });

  it('the link to a page stays live in an older reply', async () => {
    await open();
    await tap('Confirm');
    await open();
    expect(host.querySelector(`a[href*="${JORDAN.id}"]`)!.closest('fieldset')).toBeNull();
  });

  it('a week plan shows every day and the week total', async () => {
    await open({ kind: 'week', highDays: [1, 4], extra: 200, start: null }, EVEN);
    for (const w of ['Change the week plan', 'Monday2,200 → 2,400', 'Tuesday2,200 → 2,120', 'Week total15,400 → 15,400']) expect(text()).toContain(w);
    await tap('Confirm');
    expect(writes()[0]![0]).toBe('assistant_set_week_plan');
    expect(text()).toContain('Jordan’s new week plan starts Monday 11 January.');
  });

  it('very low: the button stays off until the coach ticks, and the tick is sent', async () => {
    await open({ kind: 'calories', calories: 1100 }, EVEN);
    expect(text()).toContain('1,100 kcal is below the lowest recommended for Jordan, 1,200.');
    expect(button('Yes, set 1,100 kcal')).toBeUndefined();
    act(() => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await tap('Yes, set 1,100 kcal');
    expect(writes()[0]![1]).toMatchObject({ p_calories: 1100, p_checked: true });
  });
});

describe('when it can’t be saved', () => {
  it('saving, then a refusal: nothing changed, and Try again sends the same', async () => {
    await open();
    let done: (v: unknown) => void = () => {};
    rpc.mockReturnValueOnce(new Promise((r) => (done = r)));
    await tap('Confirm');
    expect(text()).toContain('Saving…');
    expect(button('Cancel')).toBeUndefined();
    act(() => done({ data: null, error: { code: '42501' } }));
    await flush();
    expect(text()).toContain('Couldn’t save. Nothing changed.');
    await tap('Try again');
    expect(writes()).toHaveLength(2);
    expect(writes()[1]).toEqual(writes()[0]);
    expect(text()).toContain('is now 2,200 kcal');
  });

  it('no answer never says that nothing changed', async () => {
    await open();
    rpc.mockRejectedValueOnce(new Error('network'));
    await tap('Confirm');
    expect(text()).toContain('it may or may not have saved');
    expect(text()).not.toContain('Nothing changed.');
  });

  it('offline: Confirm waits', async () => {
    await open();
    online(false);
    expect(text()).toContain('You’re offline. Confirm works when you’re back.');
    expect(button('Confirm')).toBeUndefined();
    online(true);
    expect(button('Confirm')).toBeDefined();
  });

  it('a client who switched Sova off meanwhile', async () => {
    await open();
    rpc.mockResolvedValueOnce({ data: { status: 'off', off: [JORDAN.id] }, error: null });
    await tap('Confirm');
    expect(text()).toContain(assistantSwitchWords.answer('Jordan'));
    expect(button('Confirm')).toBeUndefined();
  });

  it('changed meanwhile: a fresh card with the new number, never a silent save', async () => {
    await open();
    reads = fakeSettingsReads(settingsFacts({ target: { calories: 2100, protein: 150, carbs: 200, fat: 67 }, mark: 'mark-2' }));
    rpc.mockResolvedValueOnce({ data: { status: 'changed' }, error: null });
    await tap('Confirm');
    expect(writes()).toHaveLength(1);
    expect(cards()[0]!.textContent).toContain('Replaced by a newer card');
    expect(text()).toContain('Jordan’s target changed to 2,100 since I drafted this. Check again.');
    expect(cards()[1]!.textContent).toContain('2,100 kcal');
    await tap('Confirm');
    expect(writes()[1]![1]).toMatchObject({ p_mark: 'mark-2' });
  });

  it('the client can’t be read again: the card stays, and nothing was saved', async () => {
    await open();
    reads = fakeSettingsReads(settingsFacts(), { facts: () => Promise.reject(new Error('x')) });
    rpc.mockResolvedValueOnce({ data: { status: 'changed' }, error: null });
    await tap('Confirm');
    expect(text()).toContain('Couldn’t read their nutrition. Nothing changed.');
    expect(button('Confirm')).toBeDefined();
  });
});

describe('around the card', () => {
  it('Cancel, by tap or typed, then Show it again: no question to the model', async () => {
    await open();
    await tap('Cancel');
    expect(text()).toContain('Cancelled. Nothing changed.');
    await tap('Show it again');
    expect(cards()).toHaveLength(2);
    await say('cancel');
    expect(text().match(/Cancelled\. Nothing changed\./g)).toHaveLength(2);
    expect(askSova).toHaveBeenCalledTimes(1);
    expect(writes()).toHaveLength(0);
  });

  it('a typed yes never saves; the question carries the open change', async () => {
    await open();
    askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: ['Press Confirm on the card.'], views: [], read: [], card: null, error: null } });
    await say('yes, do it');
    expect(writes()).toHaveLength(0);
    const sent = askSova.mock.calls[1]![0] as { settings: SettingsInput; active: string };
    expect(sent.active).toBe('settings');
    expect(sent.settings.card).toEqual({ client: JORDAN, ask: DAILY });
    expect(button('Confirm')).toBeDefined();
  });

  it('two Jordans: a tap picks one', async () => {
    answer({ kind: 'which', typed: 'Jordan', ask: DAILY, people: [{ client: JORDAN, line: 'Last trained Monday' }, { client: JORDAN_E, line: 'Last trained 12 days ago' }] });
    await say('Set Jordan’s target to 2,200');
    expect(text()).toContain('Two clients are called Jordan. Which one?');
    await tap('Jordan Ellis');
    expect(cards()[0]!.textContent).toContain('Jordan Ellis');
    expect(askSova).toHaveBeenCalledTimes(1);
  });

  it('dates that have passed: next week, or dates of their own', async () => {
    const past: SettingsWish = { ...TRIP, start: '2027-01-02', end: '2027-01-03' };
    await open(past, EVEN);
    expect(text()).toContain('Those dates have passed. Pick dates from today.');
    await tap('Pick dates');
    const [a, b] = [...host.querySelectorAll<HTMLInputElement>('input[type=date]')];
    setValue(a!, '2027-01-08');
    setValue(b!, '2027-01-07');
    expect(text()).toContain('The last day is before the first.');
    expect(button('Use these dates')).toBeUndefined();
    setValue(b!, '2027-01-09');
    await tap('Use these dates');
    expect(text()).toContain('Fri 8 to Sat 9 January');
    await open(past, EVEN);
    await tap('Next week');
    expect(text()).toContain('Mon 11 to Sun 17 January');
  });

  it('a clash, and what Sova never changes, link to the page', async () => {
    const temps = [{ startsOn: '2027-01-14', endsOn: '2027-01-20', label: null, targets: { calories: 2300, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' as const } }];
    await open(TRIP, settingsFacts({ temps }));
    expect(text()).toContain('Jordan already has a temporary goal, 14 to 20 January.');
    expect(text()).toContain('Jordan’s nutritionOpen the page');
    answer({ kind: 'no', say: 'Billing is also yours to change.', row: { title: 'Subscription', sub: 'Plan, renewal, cancel', href: '/subscription' } });
    await say('Cancel my subscription');
    expect(host.querySelector('a[href="/subscription"]')?.textContent).toContain('Plan, renewal, cancel');
  });
});
