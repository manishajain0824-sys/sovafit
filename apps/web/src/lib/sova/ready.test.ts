import { describe, expect, it } from 'vitest';
import { emptyThread, type SovaThread } from './loop';
import { readyAnswer } from './ready';
import type { SovaReads } from './tools';

// Ready answers (drawing free-v1, plan sova-cost.md 1b-1e): no proxy is ever passed in, so none can be called.

const ALEX = '1a000000-0000-4000-8000-000000000001';
const JORDAN = '1b000000-0000-4000-8000-000000000002';
const JORDAN_E = '1b000000-0000-4000-8000-000000000012';
const SAM = '1c000000-0000-4000-8000-000000000003';
const RILEY = '1e000000-0000-4000-8000-000000000005';
const TODAY = '2027-01-05';

function fake(over: Partial<SovaReads> = {}): SovaReads & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    clients: () => Promise.resolve([
      { id: ALEX, name: 'Alex Rivera' },
      { id: JORDAN_E, name: 'Jordan Ellis' },
      { id: JORDAN, name: 'Jordan Park' },
      { id: SAM, name: 'Sam Lee' },
    ]),
    off: () => Promise.resolve([{ id: RILEY, name: 'Riley Chen' }]),
    needs: () => Promise.resolve([
      { clientId: ALEX, reason: 'No workout for 6 days' },
      { clientId: JORDAN, reason: 'Weekly check-in not reviewed' },
      { clientId: SAM, reason: 'Sent a message yesterday' },
    ]),
    waiting: () => Promise.resolve([{ clientId: SAM, reason: 'Sent a message yesterday' }]),
    week: (id) => {
      asked.push(id);
      return Promise.resolve({ planned: 4, done: 3, missed: 0, workouts: [], lastTrained: id === JORDAN_E ? 12 : 2, messages: 1 });
    },
    messages: () => Promise.reject(new Error('never read')),
    ...over,
  };
}

const ask = (question: string, reads = fake(), thread: SovaThread = emptyThread(), pick?: string) => readyAnswer({ thread, question, today: TODAY, reads, ...(pick ? { pick } : {}) });

describe('readyAnswer', () => {
  it('who needs me: rows from the read, the off count, and a tool pair in the thread', async () => {
    const out = await ask('Who needs me today?');
    const r = out!.answer.ready!;
    expect(r).toMatchObject({ kind: 'who_needs_me', line: '3 clients need you today.', readLabel: 'What Sova read: 3 clients', rate: true });
    expect(out!.answer.notIncluded).toBe(1);
    expect(out!.answer.views[0]).toMatchObject({ kind: 'clients', rows: [{ name: 'Alex Rivera' }, { name: 'Jordan Park' }, { name: 'Sam Lee' }] });
    expect(out!.answer.read).toEqual([ALEX, JORDAN, SAM]);
    const t = out!.thread;
    expect(t.clients).toEqual([ALEX, JORDAN, SAM]);
    expect(t.details).toEqual([ALEX, JORDAN, SAM]);
    expect(t.turns.map((x) => x.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(t.turns[0]).toEqual({ role: 'user', content: 'Who needs me today?' });
    const use = t.turns[1]!.content[0] as { type: string; id: string; name: string };
    expect(use).toMatchObject({ type: 'tool_use', name: 'who_needs_me_today' });
    expect(use.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(t.turns[2]!.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: use.id });
    expect(t.turns[3]).toEqual({ role: 'assistant', content: [{ type: 'text', text: '3 clients need you today.' }] });
  });

  it('nobody needs you: "your clients" read, no rows', async () => {
    const out = await ask('who needs me', fake({ needs: () => Promise.resolve([]) }));
    expect(out!.answer.ready).toMatchObject({ line: 'Nobody needs you today.', readLabel: 'What Sova read: your clients' });
    expect(out!.answer.views).toEqual([]);
  });

  it('one client’s week: the sentence, two tiles, the client row, and the week in the thread', async () => {
    const out = await ask('How is Sam doing?');
    expect(out!.answer.ready).toMatchObject({ kind: 'client_week', line: 'Sam Lee did 3 of 4 workouts this week and last trained 2 days ago.', readLabel: 'What Sova read: Sam Lee’s week', rate: true });
    expect(out!.answer.views).toEqual([
      { kind: 'week', clientId: SAM, name: 'Sam Lee', href: `/clients/${SAM}`, tiles: [{ label: 'Workouts', value: '3 of 4' }, { label: 'Last trained', value: '2 days' }] },
    ]);
    expect(out!.answer.read).toEqual([SAM]);
    expect(out!.thread.details).toEqual([SAM]);
    expect(out!.thread.turns[1]!.content[0]).toMatchObject({ type: 'tool_use', name: 'get_client_week', input: { client_id: SAM } });
  });

  it('a picked client (a row tap) reads that id, never a resent name', async () => {
    const reads = fake();
    const out = await ask('Jordan Ellis', reads, emptyThread(), JORDAN_E);
    expect(out!.answer.ready?.kind).toBe('client_week');
    expect(reads.asked).toEqual([JORDAN_E]);
    expect(await ask('Jordan Ellis', reads, emptyThread(), '1f000000-0000-4000-8000-00000000000f')).toBeNull();
  });

  it('which one: rows with the last-trained line, no thumbs, nothing in the thread', async () => {
    const out = await ask('How is Jordan doing?');
    expect(out!.answer.ready).toMatchObject({
      kind: 'which',
      line: 'Two clients are called Jordan. Which one?',
      rate: false,
      picks: [
        { clientId: JORDAN_E, name: 'Jordan Ellis', line: 'Last trained 12 days ago' },
        { clientId: JORDAN, name: 'Jordan Park', line: 'Last trained 2 days ago' },
      ],
    });
    expect(out!.thread.turns).toEqual([]);
  });

  it('summarise a week: the first four clients by name, and Search clients', async () => {
    const out = await ask('Summarise a week');
    expect(out!.answer.ready).toMatchObject({ kind: 'pick_client', line: 'Which client?', search: '/clients', rate: false });
    expect(out!.answer.ready!.picks!.map((p) => p.name)).toEqual(['Alex Rivera', 'Jordan Ellis', 'Jordan Park', 'Sam Lee']);
    // Riley turned off AI: never listed, only counted (RULES: on ready AND AI answers).
    expect(out!.answer.ready!.picks!.map((p) => p.name)).not.toContain('Riley Chen');
    expect(out!.answer.notIncluded).toBe(1);
  });

  it('a client who turned off AI: the off words and their page, nothing read', async () => {
    const reads = fake();
    const out = await ask('How is Riley doing?', reads);
    expect(out!.answer.ready).toMatchObject({ kind: 'off', line: 'Riley Chen has turned off AI, so Sova can’t read their data.', rate: false });
    expect(out!.answer.views).toEqual([{ kind: 'link', href: `/clients/${RILEY}`, title: 'Riley Chen', sub: 'Open their page' }]);
    expect(out!.answer.read).toEqual([]);
    expect(reads.asked).toEqual([]);
  });

  it('where and how: a page row or steps, nothing in the thread', async () => {
    const where = await ask('Where do I change units?');
    expect(where!.answer.ready).toMatchObject({ kind: 'where', line: 'Change them on your Profile page.', rate: true });
    expect(where!.answer.views[0]).toMatchObject({ kind: 'link', title: 'Profile', sub: 'Units' });
    const how = await ask('How do I add an exercise?');
    expect(how!.answer.ready).toMatchObject({ kind: 'how_to', line: null });
    expect(how!.answer.ready!.steps).toHaveLength(3);
    expect(how!.answer.views[0]).toMatchObject({ kind: 'link', title: 'Exercises', sub: 'Your library' });
    expect(how!.thread.turns).toEqual([]);
  });

  it('anything else, a failed read, or Sova asking the coach something: the AI', async () => {
    expect(await ask('Draft a reply to Sam')).toBeNull();
    expect(await ask('How is Sam doing?', fake({ off: () => Promise.reject(new Error('down')) }))).toBeNull();
    expect(await ask('Who needs me today?', fake({ needs: () => Promise.reject(new Error('down')) }))).toBeNull();
    const asking: SovaThread = {
      ...emptyThread(),
      turns: [
        { role: 'user', content: 'Make Sam a workout' },
        { role: 'assistant', content: [{ type: 'tool_use', id: 'a1', name: 'ask_coach', input: { question: 'Which day?' } }] },
      ],
    };
    expect(await ask('How is Sam doing?', fake(), asking)).toBeNull();
  });

  it('a chat that read a client who is now off starts again', async () => {
    const held: SovaThread = { turns: [{ role: 'user', content: 'x' }, { role: 'assistant', content: [{ type: 'text', text: 'y' }] }], clients: [RILEY], clientText: false };
    const out = await ask('Who needs me today?', fake(), held);
    expect(out!.thread.turns[0]).toEqual({ role: 'user', content: 'Who needs me today?' });
  });

});
