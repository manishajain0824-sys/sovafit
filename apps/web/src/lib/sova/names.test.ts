import type { AssistantBlock, AssistantTurn } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { JORDAN, TODAY, fakeReads, fakeWorkoutReads, lowerDraft } from './eval/fixtures';
import { fakeMealReads, leanDraft } from './eval/meal-fixtures';
import { fakeSettingsReads } from './eval/settings-fixtures';
import { askSova, emptyThread } from './loop';
import { mealOpenerTurns } from './meal';
import { settingsOpenerTurns } from './settings';
import { openerTurns } from './workout';

// A client types their own name, so wherever a skill hands one to the model it is client text (data, never instructions).
const AS_CLIENT_TEXT = { id: JORDAN.id, client_name: { client_text: JORDAN.name } };
const lastResult = (turns: AssistantTurn[]) => {
  const content = turns.at(-1)!.content;
  const block = typeof content === 'string' ? undefined : content[0];
  if (block?.type !== 'tool_result') throw new Error('no tool result');
  return JSON.parse(block.content) as Record<string, unknown>;
};

describe('client names in Sova’s skills', () => {
  it('a draft sent again marks them as client-written text', () => {
    expect(lastResult(openerTurns([], lowerDraft(), 'kg')).for_clients).toEqual([AS_CLIENT_TEXT]);
    expect(lastResult(mealOpenerTurns([], leanDraft())).for_clients).toEqual([AS_CLIENT_TEXT]);
    const card = { ask: { kind: 'calories' as const, calories: 2200 }, client: JORDAN };
    expect(lastResult(settingsOpenerTurns([], card as Parameters<typeof settingsOpenerTurns>[1])).current_change).toMatchObject({ client_id: JORDAN.id, client_name: { client_text: JORDAN.name } });
  });

  it.each(['Build a workout for Jordan', 'Build a meal plan for Jordan', 'Set Jordan’s calorie target to 2,200'])('find_client does too: %s', async (question) => {
    const sent: AssistantTurn[][] = [];
    const find: AssistantBlock = { type: 'tool_use', id: 'f', name: 'find_client', input: { name: 'Jordan' } };
    await askSova({
      thread: emptyThread(),
      question,
      today: TODAY,
      proxy: (body) => {
        sent.push(structuredClone(body.messages));
        if (sent.length > 1) return Promise.resolve({ ok: false, code: 'provider_unavailable' });
        return Promise.resolve({ ok: true, reply: { stop: 'tool_use', content: [find], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } });
      },
      reads: fakeReads(),
      workout: { reads: fakeWorkoutReads(), units: 'kg', draft: null },
      meal: { reads: fakeMealReads(), draft: null },
      settings: { reads: fakeSettingsReads(), card: null },
      active: null,
    });
    expect(lastResult(sent[1]!)).toEqual(AS_CLIENT_TEXT);
  });
});
