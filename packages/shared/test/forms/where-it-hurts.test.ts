import { describe, expect, it } from 'vitest';
import { INITIAL_INTERVIEW, isWhereItHurtsQuestion, whereItHurtsAfter, whereItHurtsQuestion, type FormDoc } from '../../src/index';

const health = INITIAL_INTERVIEW.sections.find((s) => s.id === 'health')!;
const goals = INITIAL_INTERVIEW.sections.find((s) => s.id === 'goals')!;

describe('"Show us where" after the pain question', () => {
  it('finds the ready-made interview pain question, not medical or past injuries', () => {
    expect(whereItHurtsQuestion(INITIAL_INTERVIEW)?.id).toBe('pain');
    const byId = Object.fromEntries(health.questions.map((q) => [q.id, q]));
    expect(isWhereItHurtsQuestion(byId.pain!)).toBe(true);
    expect(isWhereItHurtsQuestion(byId.medical!)).toBe(false);
    // Past surgeries or injuries is not flagged: history, not something that hurts now.
    expect(isWhereItHurtsQuestion(byId.surgeries!)).toBe(false);
  });

  it('shows only on a Yes, after the "Where?" follow-up', () => {
    expect(whereItHurtsAfter(INITIAL_INTERVIEW, health, {})).toBeNull();
    expect(whereItHurtsAfter(INITIAL_INTERVIEW, health, { pain: { yes: false } })).toBeNull();
    expect(whereItHurtsAfter(INITIAL_INTERVIEW, health, { pain: { yes: true } })).toBe('pain_where');
  });

  it('never shows in another section', () => {
    expect(whereItHurtsAfter(INITIAL_INTERVIEW, goals, { pain: { yes: true } })).toBeNull();
  });

  it('works on a coach-made form: a flagged pain or injury Yes / No, right after it when there is no follow-up', () => {
    const doc: FormDoc = {
      v: 1,
      sections: [
        {
          id: 's',
          title: 'Health',
          questions: [
            { id: 'q1', title: 'Any injuries we should know about?', type: 'yesno', required: true, flag: true },
            { id: 'q2', title: 'Sleep quality', type: 'single', required: false, options: [{ id: 'ok', label: 'OK' }] },
          ],
        },
      ],
    };
    expect(whereItHurtsQuestion(doc)?.id).toBe('q1');
    expect(whereItHurtsAfter(doc, doc.sections[0]!, { q1: { yes: true } })).toBe('q1');
    // Not flagged for the coach: no step.
    const quiet: FormDoc = { ...doc, sections: [{ ...doc.sections[0]!, questions: [{ ...doc.sections[0]!.questions[0]!, flag: false }] }] };
    expect(whereItHurtsQuestion(quiet)).toBeNull();
  });
});
