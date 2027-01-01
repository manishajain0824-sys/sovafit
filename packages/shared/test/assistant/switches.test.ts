import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_SETTINGS_PROMPT,
  CannotChangeArgs,
  SetClientSwapsArgs,
  SetMyUnitsArgs,
  SwapsOnForAllArgs,
  assistantToolDefinitions,
  doneSwitch,
  swapAllCard,
  swapCard,
  unitsCard,
  wantsSettings,
  wantsWorkout,
  type SwapAllFacts,
  type SwitchCard,
} from '../../src/index';

const ID = '11111111-1111-4111-8111-111111111111';
const NAMES = ['Ana', 'Ben', 'Cleo', 'Dev', 'Ellie', 'Finn', 'Gus', 'Hana'];
const all = (over: Partial<SwapAllFacts> = {}): SwapAllFacts => ({ names: NAMES, already: 4, aiOff: 0, mark: 'm1', ...over });
const card = (r: SwitchCard | string): SwitchCard => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

describe('swap and unit arguments', () => {
  it('reads what a small model sends and refuses the rest', () => {
    expect(SetClientSwapsArgs.parse({ client_id: ID.toUpperCase(), swaps: 'On' })).toEqual({ client_id: ID, swaps: 'on' });
    expect(SetClientSwapsArgs.parse({ client_id: ID, swaps: false })).toEqual({ client_id: ID, swaps: 'off' });
    expect(SetClientSwapsArgs.safeParse({ client_id: ID }).success).toBe(false);
    expect(SetClientSwapsArgs.safeParse({ client_id: ID, swaps: 'on', new_clients: true }).success).toBe(false);
    expect(SwapsOnForAllArgs.safeParse({}).success).toBe(true);
    expect(SwapsOnForAllArgs.safeParse({ swaps: 'off' }).success).toBe(false);
    expect(SetMyUnitsArgs.parse({ weight: 'Pounds', distance: null })).toEqual({ weight: 'lb' });
    expect(SetMyUnitsArgs.parse({ weight: 'kilos', distance: 'miles' })).toEqual({ weight: 'kg', distance: 'mi' });
    expect(SetMyUnitsArgs.parse({})).toEqual({});
    expect(SetMyUnitsArgs.safeParse({ weight: 'stone' }).success).toBe(false);
    // Never a client's units.
    expect(SetMyUnitsArgs.safeParse({ weight: 'kg', client_id: ID }).success).toBe(false);
    expect(CannotChangeArgs.parse({ about: 'client_units', client_name: 'Jordan', unit: 'pounds' })).toEqual({ about: 'client_units', client_name: 'Jordan', unit: 'lb' });
  });

  it('opens by code on clear wording', () => {
    for (const q of [
      'Let Jordan swap workouts',
      'Stop Jordan swapping',
      'Stop Jordan from swapping his workouts',
      'Let everyone swap workouts',
      'Let Jordan swap',
      'Allow swaps for Jordan',
      'Turn on workout swaps for Jordan',
      'Turn swaps off for Jordan please',
      'Show weights in kg',
      'Show distance in miles',
      'Change Jordan to pounds',
      'Change the units',
      'Use kilometres',
      'Switch my units to metric',
    ]) expect(wantsSettings(q), q).toBe(true);
    for (const q of [
      'Swap the squats for lunges',
      'Let’s swap Tuesday’s workout for Jordan',
      'Swap Monday’s dinner in week 1 for something without fish',
      'Let Jordan swap squats for lunges',
      'How do I let Jordan swap workouts?',
      'Can Jordan swap workouts?',
      'Make the deadlift 45 kg',
      'Set the squat to 45 kg',
      'Give Jordan 20 kg squats',
      'Show me Jordan’s week',
      'Tell Jordan they can swap workouts',
    ]) expect(wantsSettings(q), q).toBe(false);
    expect(wantsWorkout('Swap the squats for lunges')).toBe(wantsWorkout('Swap the squats for lunges'));
  });

  it('the tools come with the settings skill only, and the instructions name them', () => {
    const names = (skills: Parameters<typeof assistantToolDefinitions>[0]) => assistantToolDefinitions(skills).map((t) => t.name);
    for (const n of ['set_client_swaps', 'swaps_on_for_all', 'set_my_units']) {
      expect(names(['settings'])).toContain(n);
      expect(names(['workout'])).not.toContain(n);
      expect(ASSISTANT_SETTINGS_PROMPT).toContain(n);
    }
  });
});

describe('one client’s swaps', () => {
  it('on and off, in the drawing’s words', () => {
    expect(swapCard('Jordan Park', true, false)).toMatchObject({
      label: 'Workout swaps',
      row: { title: 'Jordan Park', sub: 'Client can swap workouts' },
      was: [{ label: 'Now', text: 'Off' }, { label: 'New', text: 'On' }],
      lines: ['On: Jordan can swap today’s workout for any workout in their program.', 'Jordan will see this in the app.'],
      warning: null,
      confirm: 'Confirm',
    });
    expect(swapCard('Jordan Park', false, true)).toMatchObject({
      was: [{ label: 'Now', text: 'On' }, { label: 'New', text: 'Off' }],
      lines: ['Off: Jordan can only swap on days where you added alternates.'],
      warning: 'A swap Jordan has picked for today but not done is removed.',
      after: 'Jordan will see this in the app.',
    });
  });
  it('nothing to change', () => {
    expect(swapCard('Jordan Park', true, true)).toBe('Jordan can already swap workouts. Nothing to change.');
    expect(swapCard('Jordan Park', false, false)).toBe('Jordan’s workout swaps are already off. Nothing to change.');
  });
  it('says what was done', () => {
    expect(doneSwitch(card(swapCard('Jordan Park', true, false)), true)).toBe('Done. Jordan can swap today’s workout for any workout in their program.');
    expect(doneSwitch(card(swapCard('Jordan Park', false, true)), true)).toBe('Done. Jordan can only swap on days where you added alternates.');
  });
});

describe('everyone’s swaps', () => {
  it('names who changes, and counts who is already on', () => {
    const c = card(swapAllCard(all()));
    expect(c).toMatchObject({
      label: 'Workout swaps for all clients',
      row: { title: 'Turns swaps on for 8 clients', sub: '4 are already on' },
      was: [],
      lines: ['Ana, Ben, Cleo, Dev, Ellie, Finn, Gus, Hana', 'Each one can swap today’s workout for any workout in their program.'],
      warning: 'This replaces their Off, even if you chose it on purpose. They will see it in the app.',
      tick: 'Also use this for new clients',
      confirm: 'Turn on for 8',
      mark: 'm1',
    });
    expect(doneSwitch(c, true)).toBe('Done. Turned on for 8 clients (4 were already on). New clients start with it on.');
    expect(doneSwitch(c, false)).toBe('Done. Turned on for 8 clients (4 were already on).');
  });
  it('one client, none already on, and clients who turned AI off', () => {
    const one = card(swapAllCard(all({ names: ['Ana'], already: 0, aiOff: 1 })));
    expect(one.row).toEqual({ title: 'Turns swaps on for 1 client', sub: null });
    expect(one.lines.at(-1)).toBe('1 client has turned off AI for their data, so Sova leaves them as they are.');
    expect(doneSwitch(one, false)).toBe('Done. Turned on for 1 client.');
    expect(card(swapAllCard(all({ already: 1 }))).row!.sub).toBe('1 is already on');
    expect(swapAllCard(all({ names: [] }))).toBe('All your clients can already swap workouts. Nothing to change.');
    expect(swapAllCard(all({ names: [], aiOff: 2 }))).toBe('Your other clients can already swap workouts. 2 clients have turned off AI for their data, so Sova leaves them as they are. Nothing to change.');
    expect(swapAllCard(all({ names: [], already: 0 }))).toBe('You have no clients yet. Nothing to change.');
  });
  it('counted again at Confirm', () => {
    const before = card(swapAllCard(all()));
    const c = card(swapAllCard(all({ names: NAMES.slice(0, 6), already: 6, mark: 'm2' }), before));
    expect(c.row).toEqual({ title: 'Turns swaps on for 6 clients', sub: '6 are already on' });
    expect(c.lines).toEqual(['Two of these clients were switched on since I drafted this. Check again.', 'Ana, Ben, Cleo, Dev, Ellie, Finn']);
    expect(c.confirm).toBe('Turn on for 6');
    expect(card(swapAllCard(all({ names: NAMES.slice(0, 7), already: 5 }), before)).lines[0]).toBe('One of these clients was switched on since I drafted this. Check again.');
    expect(card(swapAllCard(all({ names: [...NAMES, 'Ivy'] }), before)).lines[0]).toBe('Your clients changed since I drafted this. Check again.');
  });
});

describe('the coach’s own units', () => {
  const LB = { weight: 'lb', distance: null } as const;
  it('distance follows weight until it was picked', () => {
    expect(card(unitsCard({ kind: 'units', weight: 'kg' }, LB, true)).lines[0]).toBe('Your units changed since I drafted this. Check again.');
    const c = card(unitsCard({ kind: 'units', weight: 'kg' }, LB));
    expect(c).toMatchObject({
      label: 'Your units',
      row: { title: 'What you see', sub: 'Weight and distance' },
      was: [{ label: 'Weight now', text: 'lb' }, { label: 'New', text: 'kg' }, { label: 'Distance now', text: 'miles' }, { label: 'New', text: 'km' }],
      lines: ['Distance follows weight because you haven’t picked it yourself. Saved numbers don’t change.'],
      keep: { label: 'Keep miles', ask: { kind: 'units', weight: 'kg', distance: 'mi' } },
    });
    expect(doneSwitch(c, true)).toBe('Done. You now see weight in kg and distance in km.');
  });
  it('keep miles pins the distance', () => {
    const c = card(unitsCard({ kind: 'units', weight: 'kg', distance: 'mi' }, LB));
    expect(c.was).toEqual([{ label: 'Weight now', text: 'lb' }, { label: 'New', text: 'kg' }]);
    expect(c).toMatchObject({ row: null, keep: null, ask: { weight: 'kg', distance: 'mi' }, lines: ['Distance stays miles. Saved numbers don’t change.'] });
  });
  it('a picked distance stays, and distance alone leaves weight', () => {
    expect(card(unitsCard({ kind: 'units', weight: 'lb' }, { weight: 'kg', distance: 'km' }))).toMatchObject({ ask: { weight: 'lb' }, lines: ['Distance stays km. Saved numbers don’t change.'], keep: null });
    const c = card(unitsCard({ kind: 'units', distance: 'mi' }, { weight: 'kg', distance: null }));
    expect(c).toMatchObject({ label: 'Your units', row: null, was: [{ label: 'Distance now', text: 'km' }, { label: 'New', text: 'miles' }], lines: ['Weight stays kg. Saved numbers don’t change.'] });
    expect(doneSwitch(c, true)).toBe('Done. You now see distance in miles.');
  });
  it('both named, both changed', () => {
    expect(card(unitsCard({ kind: 'units', weight: 'kg', distance: 'km' }, LB))).toMatchObject({ lines: ['Saved numbers don’t change.'], keep: null, row: { title: 'What you see' } });
  });
  it('nothing to change', () => {
    expect(unitsCard({ kind: 'units', weight: 'kg' }, { weight: 'kg', distance: null })).toBe('You already see weight in kg. Nothing to change.');
    expect(unitsCard({ kind: 'units', weight: 'kg', distance: 'km' }, { weight: 'kg', distance: null })).toBe('You already see weight in kg and distance in km. Nothing to change.');
  });
});
