import { describe, expect, it, vi } from 'vitest';
import type { AssistantReply } from '@caltracker/shared';
import { countedIds, JORDAN, JORDAN_E, library, MAYA, SAM, TODAY } from './eval/fixtures';
import type { ProxyAnswer, ProxyCall } from './loop';
import { askForLines, daysLine, forAnother, namesAnother, nextPaste, openPaste, partWords, pasteStale, pasteToLose, rangeWords, removeWorkout, takenLines, typedPasteStep, withDays, withResult, type Paste, type PasteCard, type PasteSet } from './paste';

const people = (cs: readonly { id: string; name: string }[]) => cs.map((client) => ({ client, line: 'Client' }));
const open = (text: string, readable = [JORDAN, SAM]) => openPaste(text, people(readable), [MAYA], library);
const next = (p: Paste) => nextPaste(p, 'kg', countedIds('4222'));
const setOf = (c: PasteCard): PasteSet => {
  if (!('set' in c) || !c.set) throw new Error(c.kind);
  return c.set;
};
const ONE = 'Legs for Jordan\nGoblet squat 4x8 @ 20kg\nLeg press 3x10';
const THREE = 'Jordan Park\nDay 1 Push\nPush-up 3x10\nDay 2 Legs\nLeg press 4x6 @ 80kg\nDay 3 Core\nPlank 3x40s';

describe('the order of the steps', () => {
  it('readable notes for one named client go straight to the draft, with no model call', () => {
    const c = next(open(ONE));
    expect(c.kind).toBe('drafts');
    expect(setOf(c)).toMatchObject({ client: JORDAN, drafts: [{ doc: { name: 'Legs' } }] });
  });
  it('asks who when two share the name or none is named; a pick goes on', () => {
    const two = next(open(ONE, [JORDAN, JORDAN_E, SAM]));
    expect(two).toMatchObject({ kind: 'who', some: true, people: [{ client: JORDAN }, { client: JORDAN_E }] });
    const none = open(ONE.replace(' for Jordan', ''));
    expect(next(none)).toMatchObject({ kind: 'who', some: false });
    expect(next({ ...none, client: SAM }).kind).toBe('drafts');
  });
  it('the client is settled before any line may be sent, and only chosen workouts send lines', () => {
    const text = `${THREE}\nthen the usual finisher`.replace('Jordan Park\n', '');
    const p = open(text);
    expect(next(p).kind).toBe('workouts');
    const picked = { ...p, picked: [p.workouts![2]!.id] };
    expect(next(picked).kind).toBe('who');
    expect(next({ ...picked, client: JORDAN }).kind).toBe('send');
    expect(next({ ...picked, picked: [p.workouts![0]!.id], client: JORDAN }).kind).toBe('drafts');
  });
  it('a week first; nothing readable makes nothing and is never sent', () => {
    expect(next(open(`Week 1\n${ONE}\nWeek 2\n${ONE}`)).kind).toBe('weeks');
    expect(next(open('hello there\nhow are you')).kind).toBe('nothing');
    expect(next(open('')).kind).toBe('nothing');
  });
  it('a name that is not in the library is a question, and skipping it is listed', () => {
    const p = open(`${ONE}\nCopenhagens 3x20s`);
    const c = next(p);
    if (c.kind !== 'names') throw new Error(c.kind);
    const set = setOf(next({ ...p, choices: { [c.questions[0]!.key]: 'skip' } }));
    expect(set.drafts[0]!.out).toMatchObject([{ why: 'skipped', text: 'Copenhagens, 3 × 20 s' }]);
  });
  it('every exercise skipped: no draft, and it says what was left out', () => {
    const p = open('Jordan\nCopenhagens 3x20s\nFlibbers 3x10');
    const c = next(p);
    if (c.kind !== 'names') throw new Error(c.kind);
    expect(next({ ...p, choices: Object.fromEntries(c.questions.map((q) => [q.key, 'skip' as const])) })).toMatchObject({ kind: 'empty', out: [{ why: 'skipped' }, { why: 'skipped' }] });
  });
  it('a client who switched Sova off: the lines stay here, and the readable ones still make a draft', () => {
    const p = open(`${ONE.replace('Jordan', 'Maya')}\nthen the usual finisher`);
    expect(p.client).toEqual(MAYA);
    expect(next(p)).toMatchObject({ kind: 'left', why: 'client' });
    expect(next({ ...p, leave: true }).kind).toBe('drafts');
  });
});

describe('the one call for left-over lines', () => {
  const TEXT = `${ONE}\nlast set of leg press to failure but Sam did not`;
  const answer = (content: AssistantReply['content']): ProxyAnswer => ({ ok: true, reply: { content, stop: 'tool_use' } as unknown as AssistantReply });
  const ask = (proxy: ProxyCall, more: Partial<Parameters<typeof askForLines>[1]> = {}, p = { ...open(`${ONE}\nfour sets of eight Push-up with Sam`), client: JORDAN }) =>
    askForLines(p, { today: TODAY, proxy, off: () => Promise.resolve([MAYA]), id: 'q', quota: null, now: () => 0, ...more });

  it('sends only the unread lines, without names, for that client', async () => {
    expect(next({ ...open(TEXT), client: JORDAN }).kind).toBe('send');
    const proxy = vi.fn<ProxyCall>().mockResolvedValue(answer([{ type: 'tool_use', id: 't', name: 'read_note_lines', input: { rows: [{ line: 1, reading: 'exercise', exercise: 'Push-up', sets: 4, reps_min: 8 }] } }]));
    const out = await ask(proxy);
    const body = proxy.mock.calls[0]![0];
    expect(body).toMatchObject({ clients: [JORDAN.id], notes: { client_id: JORDAN.id } });
    expect(JSON.stringify(body.messages)).not.toMatch(/Sam|Jordan|Goblet/);
    expect(out.why).toBeNull();
    const set = setOf(next(out.paste));
    expect(Object.values(set.drafts[0]!.said).at(-1)!.check).toEqual(['four sets of eight Push-up with Sam']);
  });
  it('no uses, paused, or a client who just switched off: nothing is sent', async () => {
    const proxy = vi.fn<ProxyCall>();
    const q = { limit: 120, left: 0, resetsAt: '2027-01-06T00:00:00Z' };
    expect((await ask(proxy, { quota: { ...q, reached: 'coach_day' } as never })).why).toBe('uses');
    expect((await ask(proxy, { quota: { ...q, reached: 'paused', resetsAt: null } as never })).why).toBe('paused');
    expect((await ask(proxy, { off: () => Promise.resolve([JORDAN]) })).why).toBe('client');
    expect((await ask(proxy, { off: () => Promise.reject(new Error('x')) })).why).toBe('failed');
    expect(proxy).not.toHaveBeenCalled();
  });
  it('a refusal, no answer, plain words or wrong arguments lose nothing', async () => {
    for (const [res, why] of [
      [{ ok: false, code: 'client_off' }, 'client'],
      [{ ok: false, code: 'unavailable' }, 'failed'],
      [answer([{ type: 'text', text: 'Sure!' }]), 'failed'],
      [answer([{ type: 'tool_use', id: 't', name: 'read_note_lines', input: { rows: 'all' } }]), 'failed'],
      [answer([{ type: 'tool_use', id: 't', name: 'build_workout', input: {} }]), 'failed'],
    ] as [ProxyAnswer, string][]) {
      const out = await ask(() => Promise.resolve(res));
      expect(out.why).toBe(why);
      expect(out.paste.asked).toBe(false);
      expect(out.paste.workouts).toHaveLength(1);
    }
  });
});

describe('the drafts', () => {
  const set = () => setOf(next({ ...open(THREE), picked: open(THREE).workouts!.map((w) => w.id) }));
  const dated = () => ({ ...set(), drafts: set().drafts.map((d, i) => ({ ...d, date: `2027-01-0${5 + i}` })) });
  it('days, range, and words for a day that is taken or used twice', () => {
    expect(withDays(set(), TODAY).drafts.every((d) => d.date === undefined)).toBe(true); // "Day 1" is never a date
    expect(rangeWords(dated())).toBe('Tuesday 5 to Thursday 7 January');
    expect(daysLine(dated())).toBe('Push Tuesday 5 · Legs Wednesday 6 · Core Thursday 7');
    const both = { ...dated(), drafts: dated().drafts.map((d) => ({ ...d, date: '2027-01-05' })) };
    expect(takenLines(both, [])).toEqual(['Push and Legs and Core are all on Tuesday 5.']);
    expect(takenLines(dated(), [{ date: '2027-01-06', name: 'Upper body' }])).toEqual(['Jordan already has Upper body on Wednesday 6. This adds a second workout.']);
  });
  it('a weekday in the notes fills its next date in', () => {
    const p = open('Jordan Park\nFriday\nPush-up 3x10\nPlank 3x40s');
    expect(withDays(setOf(next(p)), TODAY).drafts[0]!.date).toBe('2027-01-08');
  });
  it('a stopped Confirm says what went through; an answer that never came is not called "not assigned"', () => {
    const s = dated();
    const two = withResult(withResult(s, s.drafts[0]!.key, { kind: 'assigned' }), s.drafts[1]!.key, { kind: 'assigned' });
    expect(partWords(two)).toBeNull();
    expect(partWords(withResult(two, s.drafts[2]!.key, { kind: 'failed' }))).toBe('2 of 3 assigned. Core was not.');
    expect(partWords(withResult(two, s.drafts[2]!.key, { kind: 'unknown' }))).toBe('2 of 3 assigned. Core got no answer.');
    expect(partWords(withResult(s, s.drafts[0]!.key, { kind: 'failed' }))).toBe('Couldn’t save or assign. Nothing changed.');
  });
  it('another client gets new copies of the same saved workouts, with no days', () => {
    const all = dated().drafts.reduce((s, d) => withResult(s, d.key, { kind: 'assigned' }), dated() as PasteSet);
    const more = forAnother(all, SAM, countedIds('4333'));
    expect(more.drafts.map((d) => d.doc.id)).toEqual(all.drafts.map((d) => d.doc.id));
    expect(more.drafts.every((d) => d.date === undefined && !d.result && !all.drafts.some((x) => x.newId === d.newId))).toBe(true);
  });
  it('a note that names another client stops it; removing workouts keeps at least one', () => {
    expect(namesAnother(set())).toBeNull();
    const s = set();
    const bad = { ...s, drafts: s.drafts.map((d, i) => (i ? d : { ...d, doc: { ...d.doc, notes: 'Go lighter than Sam' } })) };
    expect(namesAnother(bad)).toBe('Sam');
    expect(typedPasteStep('looks good', { kind: 'drafts', set: bad })).toBeNull();
    expect(typedPasteStep('looks good', { kind: 'drafts', set: s })).toBe('days');
    expect(typedPasteStep('yes', { kind: 'confirm', set: s })).toBeNull();
    const left = s.drafts.reduce((x, d) => removeWorkout(x, d.key), s);
    expect(left.drafts).toHaveLength(1);
  });
  it('what closing loses, and what an old card says', () => {
    const s = set();
    expect(pasteToLose([{ kind: 'drafts', set: s }])).toBe(s);
    expect(pasteToLose([{ kind: 'drafts', set: s }, { kind: 'done', set: s }])).toBeNull();
    expect(pasteStale({ kind: 'drafts', set: s }, { kind: 'days', set: s })).toBe('Replaced by a newer draft');
    expect(pasteStale({ kind: 'days', set: s }, { kind: 'confirm', set: s })).toBe('Done, see below');
    expect(pasteStale({ kind: 'confirm', set: s }, { kind: 'done', set: s })).toBe('Assigned. This card is closed.');
  });
});
