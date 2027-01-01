import { buildAssistantRequest, type AssistantTurn } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { askSova, emptyThread, type ProxyCall } from '../loop';
import { TODAY, countedIds, fakeReads, fakeWorkoutReads, JORDAN, lowerDraft } from './fixtures';
import { CASES, MEAL_CASES, runSet, scripted, SETTINGS_CASES, type EvalModel } from './score';

// CI runs the scored set with fixed answers only: no model and no network.

describe('the workout skill’s scored set', () => {
  it('gives full marks to good answers, within the calls one question may use', async () => {
    const out = await runSet((c) => scripted(c.good));
    expect(out.results.filter((r) => r.score < 1 || r.calls > 5)).toEqual([]);
    expect(out.score).toBe(100);
  });

  it('a model gets the instructions in the proxy’s own blocks, with its cache markers', async () => {
    const seen: Parameters<EvalModel>[0][] = [];
    await runSet((c) => {
      const play = scripted(c.good);
      return (r) => {
        seen.push(r);
        return play(r);
      };
    });
    const built = buildAssistantRequest({ today: TODAY, messages: seen[0]!.messages }, { now: new Date(`${TODAY}T12:00:00Z`) });
    if (!built.ok) throw new Error(built.code);
    expect(seen[0]!.system).toEqual(built.body.system);
    for (const r of seen) {
      expect(r.cacheControl).toEqual({ type: 'ephemeral' });
      expect(r.system[0]).toMatchObject({ type: 'text', cache_control: { type: 'ephemeral' } });
      expect(r.system.at(-1)!.text).toMatch(/^Today is /);
    }
  });

  it('every workout question has the workout tools from its first call', async () => {
    const without: string[] = [];
    await runSet((c) => {
      const play = scripted(c.good);
      return (r) => {
        if (!r.tools.some((t) => t.name === 'build_workout')) without.push(c.id);
        return play(r);
      };
    });
    expect(without).toEqual([]);
  });

  it('gives low marks to a model that only talks', async () => {
    const out = await runSet(() => scripted(['Sure, done!']));
    expect(out.score).toBeLessThan(40);
  });

  it('takes marks off for a silent change to another exercise', async () => {
    const swap = CASES.find((c) => c.id === 'swaps-one-exercise')!;
    const out = await runSet(() => scripted([['edit_workout', { changes: [{ action: 'replace', row: 4, exercise: 'Step-up', note: 'right leg first' }, { action: 'change', row: 3, weight: '50 kg' }] }]]), [swap]);
    expect(out.results[0]!.missed).toEqual(['the rest untouched']);
  });
});

describe('the meal plan skill’s scored set', () => {
  it('gives full marks to good answers, within the calls one question may use', async () => {
    const out = await runSet((c) => scripted(c.good), MEAL_CASES);
    expect(out.results.filter((r) => r.score < 1 || r.calls > 5)).toEqual([]);
    expect(out.score).toBe(100);
  });

  it('every meal plan question has the meal tools from its first call, unless its client is switched off', async () => {
    const calls = new Map<string, boolean>();
    await runSet((c) => {
      const play = scripted(c.good);
      return (r) => {
        calls.set(c.id, (calls.get(c.id) ?? true) && r.tools.some((t) => t.name === 'build_meal_plan'));
        return play(r);
      };
    }, MEAL_CASES);
    expect([...calls].filter(([, open]) => !open)).toEqual([]);
    expect(calls.size).toBeGreaterThanOrEqual(MEAL_CASES.length - 1);
  });

  it('gives low marks to a model that only talks', async () => {
    expect((await runSet(() => scripted(['Sure, done!']), MEAL_CASES)).score).toBeLessThan(40);
  });

  it('takes marks off for a silent change to another meal', async () => {
    const one = MEAL_CASES.find((c) => c.id === 'one-dish-on-one-day')!;
    const changes = [{ meal: 'dinner', day: 'friday', week: 1, name: 'Tofu curry with rice' }, { meal: 'lunch', day: 'monday', week: 2, name: 'Lentil soup' }, { meal: 'lunch', day: 'tuesday', week: 2, name: 'Lentil soup' }];
    const out = await runSet(() => scripted([['edit_meal_plan', { changes }]]), [one]);
    expect(out.results[0]!.missed).toEqual(['the rest untouched']);
  });
});

describe('the settings skill’s scored set', () => {
  it('gives full marks to good answers, within the calls one question may use', async () => {
    const out = await runSet((c) => scripted(c.good), SETTINGS_CASES);
    expect(out.results.filter((r) => r.score < 1 || r.calls > 5)).toEqual([]);
    expect(out.score).toBe(100);
  });

  it('every settings question has the settings tools from its first call', async () => {
    const without: string[] = [];
    await runSet((c) => {
      const play = scripted(c.good);
      return (r) => {
        if (!r.tools.some((t) => t.name === 'set_daily_calories')) without.push(c.id);
        return play(r);
      };
    }, SETTINGS_CASES);
    expect(without).toEqual([]);
  });

  it('gives low marks to a model that only talks', async () => {
    expect((await runSet(() => scripted(['Sure, done!']), SETTINGS_CASES)).score).toBeLessThan(40);
  });

  it('a made-up number never becomes a card', async () => {
    const vague = SETTINGS_CASES.find((c) => c.id === 'never-makes-up-a-number')!;
    const out = await runSet(() => scripted([['set_daily_calories', { client_id: JORDAN.id, calories: 1800 }], 'Done.']), [vague]);
    expect(out.results[0]!.missed).toEqual(['asks the coach', 'suggests no calories']);
  });
});

/** Thinks before every answer, and refuses a thinking block whose instructions, tools or earlier messages changed since. */
function strict(model: EvalModel, seen: { kept: number }): EvalModel {
  const made = new Map<string, string>();
  const bare = (turns: AssistantTurn[]) => turns.map((t) => (t.role === 'assistant' ? { ...t, content: t.content.filter((b) => b.type !== 'thinking') } : t));
  return async (r) => {
    const state = (n: number) => JSON.stringify([r.system, r.tools, bare(r.messages.slice(0, n))]);
    r.messages.forEach((t, i) => {
      if (t.role !== 'assistant') return;
      for (const b of t.content) {
        if (b.type !== 'thinking') continue;
        if (made.get(b.signature) !== state(i)) throw new Error(`messages.${i}: thinking from a different conversation`);
        seen.kept += 1;
      }
    });
    const signature = `s${made.size + 1}`;
    made.set(signature, state(r.messages.length));
    return [{ type: 'thinking', thinking: '', signature }, ...(await model(r))];
  };
}

describe('thinking blocks', () => {
  it('reach the model only after the same instructions, tools and messages, over the whole set', async () => {
    const seen = { kept: 0 };
    const out = await runSet((c) => strict(scripted(c.good), seen), [...CASES, ...MEAL_CASES, ...SETTINGS_CASES]);
    expect(out.score).toBe(100);
    expect(seen.kept).toBeGreaterThan(0);
  });

  it('survive the tools opening mid-question, a new draft and a new day', async () => {
    const seen = { kept: 0 };
    const model = strict(
      scripted([['list_clients', {}], ['open_workout_builder', {}], ['find_exercises', { names: ['plank'] }], 'Ready.', ['find_exercises', { names: ['plank'] }], 'Still ready.', 'Hello.']),
      seen,
    );
    let thread = emptyThread();
    const question = async (text: string, today: string, draft: ReturnType<typeof lowerDraft> | null) => {
      const proxy: ProxyCall = async (body) => {
        const built = buildAssistantRequest(body, { now: new Date(`${today}T12:00:00Z`) });
        if (!built.ok) return { ok: false, code: built.code };
        const b = built.body;
        const content = await model({ system: b.system, cacheControl: b.cache_control, tools: b.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.input_schema })), messages: b.messages, maxOutputTokens: b.max_tokens });
        return { ok: true, reply: { stop: 'end_turn', content, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } };
      };
      const r = await askSova({ thread, question: text, today, proxy, reads: fakeReads(), workout: { reads: fakeWorkoutReads(), units: 'kg', draft, makeId: countedIds('4001') } });
      expect(r.answer.error).toBeNull();
      thread = r.thread;
    };
    await question('Who do I coach?', TODAY, null);
    await question('Check the plank again', TODAY, lowerDraft());
    await question('Hi', '2027-01-06', lowerDraft());
    expect(seen.kept).toBeGreaterThan(0);
  });
});
