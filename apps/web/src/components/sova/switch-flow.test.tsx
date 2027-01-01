// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantSwitchWords } from '@caltracker/shared';
import { JORDAN, JORDAN_E, SAM, TODAY } from '@/lib/sova/eval/fixtures';
import { fakeSettingsReads, SWAPS_OFF } from '@/lib/sova/eval/settings-fixtures';
import { readSettings, settingsSkill, type SettingsInput, type SettingsReads, type SettingsStep, type SettingsWish } from '@/lib/sova/settings';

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
vi.mock('@/lib/sova/settings-reads', () => ({ supabaseSettingsReads: () => ({ swaps: (id: string) => reads.swaps(id), swapAll: () => reads.swapAll(), units: () => reads.units(), lastTrained: () => reads.lastTrained() }) }));

import { DraftOwner } from '@/lib/use-page-draft';
import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const onClose = vi.fn();
const onUnits = vi.fn();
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
const ON: SettingsWish = { kind: 'swap', on: true };
const KG: SettingsWish = { kind: 'units', weight: 'kg' };
const open = async (wish: SettingsWish, more: Partial<SettingsReads> = {}) => {
  reads = fakeSettingsReads(undefined, more);
  answer(await readSettings(reads, wish.kind === 'swap' ? JORDAN : null, wish));
  await say('Change it');
};
const reply = (data: unknown, error: unknown = null) => rpc.mockResolvedValueOnce({ data, error });
const IN_PROGRAM = 'swap today’s workout for any workout in their program.';

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00`) });
  for (const f of [rpc, askSova, onClose, onUnits]) f.mockReset();
  rpc.mockResolvedValue({ data: { status: 'saved' }, error: null });
  Element.prototype.scrollTo = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DraftOwner userId="0c000000-0000-4000-8000-000000000009"><SovaPanel open workspaceId={WS} units="kg" onClose={onClose} onUnits={onUnits} /></DraftOwner>));
  await flush();
});
afterEach(() => {
  online(true);
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('Workout swaps in the chat (drawing swapunits-v1)', () => {
  it('on: now and new, what it means, one write at Confirm, then a link to the client’s settings', async () => {
    await open(ON);
    const card = cards()[0]!.textContent;
    for (const t of ['Workout swaps', 'Jordan Park', 'Client can swap workouts', 'NowOff', 'NewOn', `On: Jordan can ${IN_PROGRAM}`, 'Jordan will see this in the app.']) expect(card).toContain(t);
    expect(rpc).not.toHaveBeenCalled();
    await tap('Confirm');
    expect(rpc.mock.calls).toEqual([['assistant_set_client_swaps', { p_workspace: WS, p_client: JORDAN.id, p_on: true }]]);
    expect(text()).toContain(`Done. Jordan can ${IN_PROGRAM}`);
    expect(text()).not.toContain('✓');
    const link = host.querySelector<HTMLAnchorElement>('a[href$="/settings"]')!;
    expect(link.getAttribute('href')).toBe(`/clients/${JORDAN.id}/settings`);
    expect(link.textContent).toBe('Jordan’s settingsOpen the page');
    expect(onUnits).not.toHaveBeenCalled();
  });

  it('off: warns that a picked swap is removed', async () => {
    await open({ kind: 'swap', on: false }, { swaps: () => Promise.resolve(true) });
    expect(text()).toContain('Off: Jordan can only swap on days where you added alternates.');
    expect(text()).toContain('A swap Jordan has picked for today but not done is removed.');
    await tap('Confirm');
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_on: false });
  });

  it('everyone: names, the warning, and new clients ticked from the start', async () => {
    await open({ kind: 'swap_all' });
    for (const t of ['Workout swaps for all clients', 'Turns swaps on for 8 clients', '4 are already on', SWAPS_OFF.names.join(', '), 'This replaces their Off, even if you chose it on purpose. They will see it in the app.']) expect(text()).toContain(t);
    expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
    await tap('Turn on for 8');
    expect(rpc.mock.calls).toEqual([['assistant_swaps_on_for_all', { p_workspace: WS, p_new_clients: true, p_mark: 'off-8' }]]);
    expect(text()).toContain('Done. Turned on for 8 clients (4 were already on). New clients start with it on.');
  });

  it('everyone, unticked: new clients stay as they are, and Sova does not say otherwise', async () => {
    await open({ kind: 'swap_all' });
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await tap('Turn on for 8');
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_new_clients: false });
    expect(text()).not.toContain('New clients start');
  });

  it('changed meanwhile: counted again, and nothing is saved until the coach confirms the new card', async () => {
    await open({ kind: 'swap_all' });
    reads = fakeSettingsReads(undefined, { swapAll: () => Promise.resolve({ names: SWAPS_OFF.names.slice(0, 6), already: 6, aiOff: 0, mark: 'off-6' }) });
    reply({ status: 'changed' });
    await tap('Turn on for 8');
    expect(cards()).toHaveLength(2);
    expect(cards()[0]!.textContent).toContain('Replaced by a newer card');
    expect(cards()[1]!.textContent).toContain('Two of these clients were switched on since I drafted this. Check again.');
    await tap('Turn on for 6');
    expect(rpc.mock.calls[1]![1]).toMatchObject({ p_mark: 'off-6' });
  });

  it('a client who turned Sova off meanwhile: says so, and Confirm stays off', async () => {
    await open(ON);
    reply({ status: 'off', off: [JORDAN.id] });
    await tap('Confirm');
    expect(text()).toContain(`${assistantSwitchWords.answer('Jordan')} Nothing changed.`);
    expect(button('Confirm')).toBeUndefined();
  });

  it('two Jordans: the one picked gets the card', async () => {
    reads = fakeSettingsReads();
    answer({ kind: 'which', typed: 'Jordan', ask: ON, people: [{ client: JORDAN, line: 'Last trained Monday' }, { client: JORDAN_E, line: 'Last trained 12 days ago' }] });
    await say('Let Jordan swap');
    expect(text()).toContain('Two clients are called Jordan. Which one?');
    await tap('Jordan Ellis');
    await tap('Confirm');
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_client: JORDAN_E.id });
  });
});

describe('The coach’s own units in the chat', () => {
  it('weight takes a distance never picked along, and says why; the page is told once it is saved', async () => {
    await open(KG);
    for (const t of ['What you seeWeight and distance', 'Weight nowlb', 'Newkg', 'Distance nowmiles', 'Newkm', 'Distance follows weight because you haven’t picked it yourself. Saved numbers don’t change.']) expect(text()).toContain(t);
    await tap('Confirm');
    expect(rpc.mock.calls).toEqual([['assistant_set_my_units', { p_workspace: WS, p_weight: 'kg', p_distance: null, p_mark: 'lb|' }]]);
    expect(onUnits).toHaveBeenCalledTimes(1);
  });

  it('"Keep miles" draws the card again with the distance left alone', async () => {
    await open(KG);
    await tap('Keep miles');
    expect(cards().at(-1)!.textContent).not.toContain('Distance now');
    await tap('Confirm');
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_weight: 'kg', p_distance: 'mi' });
  });

  it('"Weight or distance?": a tap answers it without the model', async () => {
    await open({ kind: 'units' });
    expect(text()).toContain('Weight or distance?');
    await tap('Distance in km');
    expect(askSova).toHaveBeenCalledTimes(1);
    expect(cards()[0]!.textContent).toContain('Weight stays lb. Saved numbers don’t change.');
  });

  it('units changed elsewhere meanwhile: the new card says so', async () => {
    await open(KG);
    reads = fakeSettingsReads(undefined, { units: () => Promise.resolve({ weight: 'lb', distance: 'mi' }) });
    reply({ status: 'changed' });
    await tap('Confirm');
    expect(cards()[1]!.textContent).toContain('Your units changed since I drafted this. Check again.');
    expect(onUnits).not.toHaveBeenCalled();
  });
});

describe('States of both cards', () => {
  it('failed: says nothing changed, and Try again sends it once more', async () => {
    await open(ON);
    reply(null, { code: '42501', message: 'no_access' });
    await tap('Confirm');
    expect(text()).toContain('Couldn’t save. Nothing changed.');
    await tap('Try again');
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Done.');
  });

  it('no answer: never claims that nothing changed', async () => {
    await open(ON);
    reply(null, { code: '', message: 'Failed to fetch' });
    await tap('Confirm');
    expect(text()).toContain('No answer, so it may or may not have saved.');
  });

  it('offline: Confirm is off', async () => {
    await open(KG);
    online(false);
    expect(text()).toContain('You’re offline. Confirm works when you’re back.');
    expect(button('Confirm')).toBeUndefined();
  });

  it('a second press while it saves sends nothing more', async () => {
    await open(ON);
    let done: (v: unknown) => void = () => {};
    rpc.mockReturnValueOnce(new Promise((r) => (done = r)));
    await tap('Confirm');
    const saving = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Saving…')!;
    expect(saving.disabled).toBe(true);
    act(() => saving.click());
    await act(async () => { done({ data: { status: 'saved' }, error: null }); await Promise.resolve(); });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it.each([['the button', () => tap('Cancel')], ['the typed word', () => say('cancel')]])('Cancel by %s, then "Show it again" for everyone', async (_, cancel) => {
    await open({ kind: 'swap_all' });
    await cancel();
    expect(text()).toContain('Cancelled. Nothing changed.');
    await tap('Show it again');
    expect(cards().at(-1)!.textContent).toContain('Turns swaps on for 8 clients');
    expect(rpc).not.toHaveBeenCalled();
    expect(askSova).toHaveBeenCalledTimes(1);
  });

  it('a card that can’t be read says so', async () => {
    await open({ kind: 'units' });
    reads = fakeSettingsReads(undefined, { units: () => Promise.reject(new Error('x')) });
    await tap('Weight in kg');
    expect(text()).toContain('Couldn’t read the settings. Nothing changed. Try that again.');
  });

  it('a follow-up question knows the card on screen', async () => {
    await open(KG);
    answer({ kind: 'no', say: 'x', row: null });
    await say('and keep miles');
    const sent = askSova.mock.calls[1]![0] as { settings: SettingsInput; active: string };
    expect(sent.active).toBe('settings');
    expect(sent.settings.card).toEqual({ client: null, ask: KG });
  });
});

describe('What the model is told', () => {
  it('only that a card is shown: no names, counts or units', async () => {
    const r = fakeSettingsReads();
    for (const [name, args] of [['swaps_on_for_all', {}], ['set_my_units', { weight: 'kg' }]] as const) {
      const skill = settingsSkill({ reads: r, card: null }, { today: TODAY, readable: [JORDAN, SAM], off: [], words: '' });
      const out = await skill.run(name, args);
      expect(skill.step?.kind).toBe('switch');
      expect(out.clientIds).toEqual([]);
      expect(out.content).not.toMatch(/Rivera|Ellis|\b[48]\b|lb|miles/);
    }
  });
});
