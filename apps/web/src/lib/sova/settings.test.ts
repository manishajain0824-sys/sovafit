import { buildAssistantRequest, type AssistantBlock, type AssistantTurn, type SettingsFacts } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { ALEX, JORDAN, JORDAN_E, MAYA, SAM, TODAY, countedIds, fakeReads, fakeWorkoutReads, lowerDraft } from './eval/fixtures';
import { fakeMealReads } from './eval/meal-fixtures';
import { EVEN, fakeSettingsReads, settingsFacts } from './eval/settings-fixtures';
import { askSova, emptyThread, type ProxyCall, type SovaThread } from './loop';
import { readSettings, type SettingsInput, type SettingsReads } from './settings';
import { confirmSovaSettings } from './settings-confirm';
import { supabaseSettingsReads } from './settings-reads';
import { standIn } from './skill-base';
import type { SovaReads } from './tools';

const call = (id: string, name: string, input: Record<string, unknown>): AssistantBlock => ({ type: 'tool_use', id, name, input });
const text = (t: string): AssistantBlock => ({ type: 'text', text: t });
const find = (name = 'Jordan') => [call('f', 'find_client', { name })];

type More = { thread?: SovaThread; reads?: SovaReads; facts?: SettingsFacts; settingsReads?: Partial<SettingsReads>; card?: SettingsInput['card']; withWorkout?: boolean };
function ask(question: string, replies: AssistantBlock[][], more: More = {}) {
  const sent: AssistantTurn[][] = [];
  const proxy: ProxyCall = (body) => {
    sent.push(structuredClone(body.messages));
    const content = replies[sent.length - 1];
    if (!content) return Promise.resolve({ ok: false, code: 'provider_unavailable' });
    return Promise.resolve({ ok: true, reply: { stop: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', content, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } });
  };
  return askSova({
    thread: more.thread ?? emptyThread(),
    question,
    today: TODAY,
    proxy,
    reads: more.reads ?? fakeReads(),
    workout: { reads: fakeWorkoutReads(), units: 'kg', draft: more.withWorkout ? lowerDraft() : null, makeId: countedIds('4001') },
    meal: { reads: fakeMealReads(), draft: null, makeId: countedIds('4002') },
    settings: { reads: fakeSettingsReads(more.facts, more.settingsReads), card: more.card ?? null },
    active: more.card ? 'settings' : more.withWorkout ? 'workout' : null,
  }).then((r) => ({ ...r, sent, all: JSON.stringify(r.thread.turns) }));
}
const daily = (calories: unknown, client_id = JORDAN.id) => [call('s', 'set_daily_calories', { client_id, calories })];
const temporary = (start: string, end: string, calories = 2400) => [call('s', 'set_temporary_goal', { client_id: JORDAN.id, calories, start, end })];
const week = (more: Record<string, unknown> = {}) => [call('s', 'set_week_plan', { client_id: JORDAN.id, higher_days: ['monday', 'thursday'], ...more })];
const two = (off = [MAYA]) => fakeReads([ALEX, JORDAN, JORDAN_E, SAM], { off: () => Promise.resolve(off) });
/** The tools the model would get with these messages. */
const toolsFor = (messages: AssistantTurn[]) => {
  const built = buildAssistantRequest({ today: TODAY, messages }, { now: new Date(`${TODAY}T12:00:00Z`) });
  if (!built.ok) throw new Error(built.code);
  return built.body.tools.map((t) => t.name);
};

describe('asking Sova for other calories', () => {
  it('opens the tools from the coach’s words and ends at the card: no more model calls', async () => {
    const { answer, sent } = await ask('Set Jordan’s calorie target to 2,200', [find(), daily(2200)]);
    expect(sent).toHaveLength(2);
    expect(toolsFor(sent[0]!)).toContain('set_daily_calories');
    expect(toolsFor(sent[0]!)).not.toContain('build_meal_plan');
    expect(answer).toMatchObject({ texts: [], views: [], read: [], error: null });
    expect(answer.settings).toMatchObject({ kind: 'card', client: JORDAN, lead: 'Check it, then press Confirm.', card: { ask: { kind: 'calories', calories: 2200 }, label: 'Change a nutrition target', warning: null } });
  });

  it('the settings tools stay out of a question about something else', async () => {
    const { sent } = await ask('Who needs me today?', [[text('Nobody.')]]);
    expect(toolsFor(sent[0]!)).toContain('open_settings');
    expect(toolsFor(sent[0]!)).not.toContain('set_daily_calories');
  });

  it('the client’s own numbers never reach the model', async () => {
    const facts = settingsFacts({ target: { calories: 1987, protein: 151, carbs: 203, fat: 61 }, minCalories: 1343, meal: { name: 'Secret plan', average: 2111 }, mark: 'mark-x' });
    for (const calls of [daily(2200), daily(1200), temporary('2027-01-11', '2027-01-17', 2200), temporary('2027-01-02', '2027-01-03', 2200), week()]) {
      const { all, sent, answer } = await ask('Set Jordan’s calorie target to 2,200, or 1,200, more on Mondays and Thursdays', [find(), calls], { facts });
      expect(answer.settings?.kind).toMatch(/card|stop/);
      for (const private_ of ['1987', '1,987', '151', '203', '1343', '1,343', 'Secret', '2111', 'mark-x']) expect(all + JSON.stringify(sent), private_).not.toContain(private_);
    }
  });

  it('only the coach’s own typed number: anything else goes back to the model', async () => {
    const made = await ask('Lower Jordan’s calorie target', [find(), daily(1800), [call('q', 'ask_coach', { question: 'What should the new daily target be?' })]]);
    expect(JSON.stringify(made.sent[2])).toContain('the coach did not type 1800');
    expect(made.answer.settings).toMatchObject({ kind: 'ask' });
    const extra = await ask('More on Jordan’s training days, Monday and Thursday', [find(), week({ extra_calories: 450 }), week()]);
    expect(JSON.stringify(extra.sent[2])).toContain('the coach did not type 450');
    expect(extra.answer.settings).toMatchObject({ kind: 'card', card: { ask: { kind: 'week', extra: 200 } } });
  });

  it('a question never suggests calories', async () => {
    const { sent, answer } = await ask('Lower Jordan’s calorie target', [[call('a', 'ask_coach', { question: 'How low?', choices: ['1,800', '1,600'] })], [call('b', 'ask_coach', { question: 'What should the new daily target be?' })]]);
    expect(JSON.stringify(sent[1])).toContain('never suggest calories');
    expect(answer.settings).toEqual({ kind: 'ask', question: 'What should the new daily target be?', rows: [] });
  });

  it('an answer to Sova’s question keeps the tools open', async () => {
    const one = await ask('Lower Jordan’s calorie target', [[call('a', 'ask_coach', { question: 'What should it be?' })]]);
    const next = await ask('1,900 please', [find(), daily(1900)], { thread: one.thread });
    expect(toolsFor(next.sent[0]!)).toContain('set_daily_calories');
    expect(next.answer.settings).toMatchObject({ kind: 'card', card: { ask: { calories: 1900 } } });
  });

  it('a follow-up changes the card on screen, for the same client', async () => {
    const { sent, answer } = await ask('make it 2,300', [daily(2300)], { card: { client: JORDAN, ask: { kind: 'calories', calories: 2200 } }, reads: two() });
    expect(JSON.stringify(sent[0])).toContain('current_change');
    expect(JSON.stringify(sent[0])).toContain('Jordan Park');
    expect(answer.settings).toMatchObject({ kind: 'card', client: JORDAN, card: { ask: { calories: 2300 } } });
  });

  it('a card for a client who switched Sova off, or left, is not sent', async () => {
    const { sent } = await ask('make it 2,300', [[text('For whom?')]], { card: { client: MAYA, ask: { kind: 'calories', calories: 2200 } } });
    expect(JSON.stringify(sent)).not.toContain('Maya');
  });
});

describe('dates', () => {
  it('a temporary goal between the coach’s dates', async () => {
    const { answer } = await ask('Jordan is travelling, give them 2,400 from 11 to 17 January', [find(), temporary('2027-01-11', '2027-01-17')], { facts: EVEN });
    expect(answer.settings).toMatchObject({ kind: 'card', card: { ask: { kind: 'temporary', calories: 2400, start: '2027-01-11', end: '2027-01-17' }, sub: 'Mon 11 to Sun 17 January' } });
  });

  it('passed dates and a clash are said to the coach, without another model call', async () => {
    const past = await ask('Give Jordan 2,400 from 1 to 3 January', [find(), temporary('2027-01-01', '2027-01-03')]);
    expect(past.sent).toHaveLength(2);
    expect(past.answer.settings).toMatchObject({ kind: 'stop', why: 'past', say: 'Those dates have passed. Pick dates from today.', today: TODAY });
    const temps = [{ startsOn: '2027-01-14', endsOn: '2027-01-20', label: null, targets: { calories: 2300, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' as const } }];
    const clash = await ask('Give Jordan 2,400 from 11 to 17 January', [find(), temporary('2027-01-11', '2027-01-17')], { facts: settingsFacts({ temps }) });
    expect(clash.answer.settings).toMatchObject({ kind: 'stop', why: 'overlap', say: 'Jordan already has a temporary goal, 14 to 20 January. Pick other dates, or change that one in nutrition.' });
    expect(clash.all).not.toContain('14 to 20');
  });

  it('a week plan starts on the next Monday, or the Monday after the day the coach named', async () => {
    const start = async (more: Record<string, unknown>) => {
      const { answer } = await ask('More on Jordan’s training days, Monday and Thursday', [find(), week(more)], { facts: EVEN });
      return answer.settings?.kind === 'card' && answer.settings.card.ask.kind === 'week' ? answer.settings.card.ask.start : answer.settings;
    };
    expect(await start({})).toBe('2027-01-11');
    expect(await start({ start: '2027-01-20' })).toBe('2027-01-25');
    expect(await start({ start: '2027-01-01' })).toMatchObject({ kind: 'stop', why: 'past' });
    const far = await ask('More on Jordan’s training days, Monday and Thursday', [find(), week({ start: '2027-06-01' })], { facts: EVEN });
    expect(JSON.stringify(far.thread.turns) + String(far.answer.error)).toMatch(/can’t answer/);
  });
});

describe('who it is for', () => {
  it('two Jordans: the coach picks on a card, and the change waits', async () => {
    const { answer, sent } = await ask('Set Jordan’s target to 2,200', [find(), daily(2200, standIn('Jordan'))], { reads: two() });
    expect(sent).toHaveLength(2);
    expect(answer.settings).toMatchObject({ kind: 'which', typed: 'Jordan', ask: { kind: 'calories', calories: 2200 }, people: [{ client: JORDAN, line: 'Last trained yesterday' }, { client: JORDAN_E, line: 'Last trained 12 days ago' }] });
  });

  it('a name nobody has, and an id that is nobody’s', async () => {
    const none = await ask('Set Jordy’s target to 2,200', [find('Jordy'), daily(2200, standIn('Jordy'))]);
    expect(none.answer.settings).toMatchObject({ kind: 'nobody', typed: 'Jordy' });
    const facts = vi.fn();
    const other = await ask('Set Jordan’s target to 2,200', [daily(2200, '1f000000-0000-4000-8000-000000000009'), [text('Who?')]], { settingsReads: { facts } });
    expect(other.answer.settings).toBeUndefined();
    expect(facts).not.toHaveBeenCalled();
  });

  it('a client who switched Sova off: no card, and nothing is read', async () => {
    const facts = vi.fn();
    const named = await ask('Set Maya’s target to 2,200', [], { settingsReads: { facts } });
    expect(named.sent).toHaveLength(0);
    expect(named.answer.views[0]).toMatchObject({ kind: 'off' });
    const byId = await ask('Set the target to 2,200', [daily(2200, MAYA.id)], { settingsReads: { facts } });
    expect(byId.answer.views[0]).toMatchObject({ kind: 'off' });
    expect(byId.answer.settings).toBeUndefined();
    expect(facts).not.toHaveBeenCalled();
  });
});

describe('what Sova never changes', () => {
  it.each([
    ['Change my password', { about: 'my_sign_in' }, 'You do that one yourself, so your account stays yours.', '/profile'],
    ['Cancel my subscription', { about: 'my_subscription' }, 'Billing is also yours to change.', '/subscription'],
    ['Change Jordan’s email', { about: 'client_sign_in', client_name: 'Jordan' }, 'Only Jordan can change their sign-in details.', null],
    ['Change a client’s email', { about: 'client_sign_in', client_name: 'Nobody' }, 'Only the client can change their sign-in details.', null],
  ])('%s', async (question, input, say, href) => {
    const { answer, sent } = await ask(question, [[call('n', 'cannot_change', input)]]);
    expect(sent).toHaveLength(1);
    expect(answer.settings).toMatchObject({ kind: 'no', say });
    expect(answer.settings?.kind === 'no' && (answer.settings.row?.href ?? null)).toBe(href);
  });
});

describe('next to the other skills', () => {
  it('a card ends the question: a second change, or a message, is refused', async () => {
    const { answer } = await ask('Set Jordan’s calorie target to 2,200', [find(), [...daily(2200), call('m', 'send_message', { client_id: JORDAN.id, body: 'Hi' })]]);
    expect(answer.settings?.kind).toBe('card');
    expect(answer.card).toBeNull();
  });
  it('clear words about a target win over the workout on screen', async () => {
    const { sent, answer } = await ask('Set Jordan’s calorie target to 2,200', [find(), daily(2200)], { withWorkout: true });
    expect(toolsFor(sent[0]!)).toContain('set_daily_calories');
    expect(answer.workout).toBeUndefined();
  });
  it('a failed read is an error for the model, never a card', async () => {
    const { answer } = await ask('Set Jordan’s calorie target to 2,200', [find(), daily(2200), [text('I can’t read that now.')]], { settingsReads: { facts: () => Promise.reject(new Error('x')) } });
    expect(answer.settings).toBeUndefined();
    expect(answer.texts).toEqual(['I can’t read that now.']);
  });
});

describe('reading again', () => {
  it('after a change meanwhile: the new number, and what changed', async () => {
    const first = await readSettings(fakeSettingsReads(), JORDAN, { kind: 'calories', calories: 2200 });
    if (first.kind !== 'card') throw new Error('no card');
    const again = await readSettings(fakeSettingsReads(settingsFacts({ target: { calories: 2100, protein: null, carbs: null, fat: null }, mark: 'mark-2' })), JORDAN, first.card.ask, first.card);
    expect(again).toMatchObject({ kind: 'card', lead: 'Jordan’s target changed to 2,100 since I drafted this. Check again.', card: { mark: 'mark-2', was: [{ text: '2,100 kcal' }, { text: '2,200 kcal' }] } });
  });

  it('reads one client through the checked function, as GET', async () => {
    const row = { today: TODAY, target: { calories: 2000, protein_g: 150, carbs_g: null, fat_g: '67.0', min_calories: 1300 }, plans: [], temps: [{ starts_on: '2027-01-14', ends_on: '2027-01-20', calories: 2300, protein_g: null, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null, high_days_from: null, extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null }], training: ['2027-01-07'], meal: { name: 'Lean', average: 2199 }, mark: 'm' };
    const rpc = vi.fn().mockResolvedValue({ data: row, error: null });
    const reads = supabaseSettingsReads({ rpc } as never, 'ws', fakeWorkoutReads());
    expect(await reads.facts(JORDAN.id)).toEqual({ today: TODAY, target: { calories: 2000, protein: 150, carbs: null, fat: 67 }, minCalories: 1300, plans: [], temps: [{ startsOn: '2027-01-14', endsOn: '2027-01-20', label: null, targets: { calories: 2300, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' } }], trainingDays: ['2027-01-07'], meal: { name: 'Lean', average: 2199 }, mark: 'm' });
    expect(rpc).toHaveBeenCalledWith('assistant_settings_client', { p_workspace: 'ws', p_client: JORDAN.id }, { get: true });
    rpc.mockResolvedValue({ data: { ...row, temps: [{ ...row.temps[0], calories: null }] }, error: null });
    await expect(reads.facts(JORDAN.id)).rejects.toThrow();
    rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
    await expect(reads.facts(JORDAN.id)).rejects.toThrow();
  });
});

describe('Confirm', () => {
  const cardFor = async (wish: Parameters<typeof readSettings>[2]) => {
    const s = await readSettings(fakeSettingsReads(EVEN), JORDAN, wish);
    if (s.kind !== 'card') throw new Error('no card');
    return s.card;
  };
  const send = async (wish: Parameters<typeof readSettings>[2], result: unknown, checked = false) => {
    const rpc = vi.fn().mockResolvedValue(result);
    return { out: await confirmSovaSettings({ rpc } as never, 'ws', JORDAN.id, await cardFor(wish), checked), rpc };
  };
  const saved = { data: { status: 'saved' }, error: null };

  it('each kind calls its own function once, with the mark and the tick', async () => {
    const who = { p_workspace: 'ws', p_client: JORDAN.id, p_mark: 'mark-1' };
    expect((await send({ kind: 'calories', calories: 1100 }, saved, true)).rpc.mock.calls).toEqual([['assistant_set_calories', { ...who, p_checked: true, p_calories: 1100 }]]);
    expect((await send({ kind: 'temporary', calories: 2400, start: '2027-01-11', end: '2027-01-17' }, saved)).rpc.mock.calls).toEqual([['assistant_set_temporary_goal', { ...who, p_checked: false, p_calories: 2400, p_starts_on: '2027-01-11', p_ends_on: '2027-01-17' }]]);
    expect((await send({ kind: 'week', highDays: [1, 4], extra: 200, start: null }, saved)).rpc.mock.calls).toEqual([['assistant_set_week_plan', { ...who, p_checked: false, p_starts_on: '2027-01-11', p_high_days: [1, 4], p_extra_carbs_g: 50 }]]);
  });

  it.each([
    [saved, 'saved'],
    [{ data: { status: 'off', off: [JORDAN.id] }, error: null }, 'off'],
    [{ data: { status: 'changed' }, error: null }, 'changed'],
    [{ data: { status: 'past' }, error: null }, 'past'],
    [{ data: null, error: { code: '23P01' } }, 'changed'],
    [{ data: null, error: { code: '42501' } }, 'failed'],
    [{ data: null, error: { code: '' } }, 'unknown'],
    [{ data: { status: 'what' }, error: null }, 'unknown'],
  ])('%j is %s', async (result, out) => {
    expect((await send({ kind: 'calories', calories: 2300 }, result)).out).toBe(out);
  });
  it('no answer at all is not a failure: it may have been saved', async () => {
    const rpc = vi.fn().mockRejectedValue(new Error('network'));
    expect(await confirmSovaSettings({ rpc } as never, 'ws', JORDAN.id, await cardFor({ kind: 'calories', calories: 2300 }), false)).toBe('unknown');
  });
});
