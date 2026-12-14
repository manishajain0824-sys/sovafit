import { describe, expect, it } from 'vitest';
import { BANNED_WORDS } from '../../src/food/day-feedback';
import {
  CLIENT_TEXT,
  COACH_TEXT,
  INSIGHT_BANNED_WORDS,
  RULE_AUDIENCE,
  RULE_IDS,
  bannedWordPattern,
  fillText,
  findCausalPhrase,
  findInsightBannedWord,
  mayReachClient,
  textProblems,
  type AutomationText,
} from '../../src/insights/wording';

describe('banned words', () => {
  it('keeps N3 words and adds the A1/I1 ones', () => {
    for (const w of BANNED_WORDS) expect(INSIGHT_BANNED_WORDS).toContain(w);
    for (const w of ['lazy', 'fail', 'failure', 'slacking', 'gave up', 'excuse', 'overweight', 'fat', 'should have', 'too much', 'disappointing', 'you ate']) {
      expect(findInsightBannedWord(`Some ${w.toUpperCase()} text`)).toBe(w);
    }
  });
  it('matches whole words only and ignores clean text', () => {
    expect(findInsightBannedWord('Fatigue is normal, and so is a fantastic week')).toBeNull();
    expect(findInsightBannedWord('Want to move it?')).toBeNull();
    expect(findInsightBannedWord('You should   have rested')).toBe('should have');
    expect(findInsightBannedWord("Don’t skip it")).toBe('skip');
  });
});

describe('endings and health-claim words', () => {
  it.each([
    'She is fasting', 'he skipped it', 'Cheats happen', 'earned it', 'Detoxes', 'restricted', 'starving', 'excuses', 'diets', 'fail', 'fails', 'failed', 'failing', 'failure', 'it failed twice',
    'diagnosed', 'diagnosing it', 'a diagnosis', 'treats', 'treated', 'treating', 'Treatments', 'cured', 'curing', 'cures', 'rehabs',
    'rehabilitation', 'fix your form', 'Is it safe for you', 'too  much', 'overweight', 'lazy', 'failures',
  ])('flags: %s', (text) => {
    expect(findInsightBannedWord(text)).not.toBeNull();
  });
  it.each(['treadmill', 'retreat', 'secure', 'fatigue', 'learn', 'safe place', 'curiosity', 'a fantastic week', 'failsafe', 'failover'])('does not flag: %s', (text) => {
    expect(findInsightBannedWord(text)).toBeNull();
  });
  it('bannedWordPattern is the one pattern the SQL must mirror', () => {
    expect(bannedWordPattern('treat')).toBe('treat(?:s|es|ed|ing|ings)?');
    expect(bannedWordPattern('safe for')).toBe('safe\\s+for(?:s|es|ed|ing|ings)?');
    expect(bannedWordPattern('cure')).toBe('(?:cure(?:s|d|es|ed|ing|ings)?|cur(?:ed|ing|ings))');
  });
});

describe('catalogue', () => {
  const all = [...Object.entries(CLIENT_TEXT), ...Object.entries(COACH_TEXT)] as [string, AutomationText][];
  it.each(all)('%s passes its audience rules', (_k, t) => {
    expect(textProblems(t)).toEqual([]);
  });
  it('flags a bad client line and a causal coach line', () => {
    expect(textProblems({ audience: 'client', title: 'Hi', body: 'You missed Tuesday' })).not.toEqual([]);
    expect(textProblems({ audience: 'client', title: 'Hi', body: 'Your weight is up' })).not.toEqual([]);
    expect(textProblems({ audience: 'client', title: 'Hi', body: 'Do not be lazy' })).not.toEqual([]);
    expect(textProblems({ audience: 'coach', title: 'x', body: 'Sleep fell because of work' })).not.toEqual([]);
    expect(findCausalPhrase('Fewer sessions due to travel')).toBe('due to');
    expect(findCausalPhrase('In the same week')).toBeNull();
  });
  it('coach text uses the facts-only phrasing', () => {
    expect(COACH_TEXT.lower_output_intake.body).toContain('in the same week');
    expect(COACH_TEXT.weight_not_enough.body).toContain('Not enough data');
  });
  it('fills slots and never prints undefined', () => {
    expect(fillText(CLIENT_TEXT.training_day.body, { kcal: '2,450' })).toBe('Training day: your target today is 2,450 kcal.');
    expect(fillText('{a} and {b}', { a: 1 })).toBe('1 and ');
  });
  it('filled client text still passes', () => {
    const t = { ...CLIENT_TEXT.session_waiting, body: fillText(CLIENT_TEXT.session_waiting.body, { workout: 'Upper A' }) };
    expect(textProblems(t)).toEqual([]);
    expect(t.body).toBe("Yesterday's Upper A is still waiting. Want to move it?");
  });
});

describe('audience', () => {
  it('weight, intake, effort, sleep and attendance findings are coach only', () => {
    for (const r of ['weight_vs_plan', 'lower_output_intake', 'harder_same_load', 'sleep_shift', 'logging_dropped', 'weekday_misses', 'training_rest_suggestion'] as const) {
      expect(mayReachClient(r)).toBe(false);
      expect(RULE_AUDIENCE[r]).toEqual(['coach']);
    }
  });
  it('the client nudges are the positive ones', () => {
    for (const r of ['checkin', 'checkin_reminder', 'missed_session', 'quiet_week', 'rescan', 'protein_under', 'training_day'] as const) expect(mayReachClient(r)).toBe(true);
  });
  it('every rule has an audience, and every coach-only rule has no client text', () => {
    for (const r of RULE_IDS) expect(RULE_AUDIENCE[r].length).toBeGreaterThan(0);
    for (const t of Object.values(CLIENT_TEXT)) expect(t.audience).toBe('client');
    for (const t of Object.values(COACH_TEXT)) expect(t.audience).toBe('coach');
  });
});
