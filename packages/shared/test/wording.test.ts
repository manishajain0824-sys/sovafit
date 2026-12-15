import { describe, expect, it } from 'vitest';
import { ALSO_CHECKS, BUILTIN_TESTS, EVIDENCE_LABELS, FINDING_RULES } from '../src/assessment';
import { BUILTIN_CORRECTIVES, DIRECTION_LABELS } from '../src/assessment/correctives';
import { MARK_WORDS, bannedWords, collectStrings, lacksPossibly } from '../src/safety/wording';

describe('bannedWords', () => {
  it.each(['We diagnose this', 'treatment plan', 'a cure', 'rehab move', 'Fix your knees', 'Safe for you'])('flags %j', (t) => {
    expect(bannedWords(t).length).toBeGreaterThan(0);
  });
  it('does not flag plain coaching copy', () => {
    expect(bannedWords('Knees cave in; strengthen the glutes. Retreat, treadmill, secure.')).toEqual([]);
  });
});

describe('lacksPossibly', () => {
  it('requires possibly on a muscle mark', () => {
    expect(lacksPossibly('Overactive')).toBe(true);
    expect(lacksPossibly('Possibly overactive')).toBe(false);
  });
});

describe('shared copy', () => {
  const tables: Record<string, unknown> = {
    // Citations (`sources`) name journals such as "J Sport Rehabil"; they are references, not copy.
    BUILTIN_TESTS: BUILTIN_TESTS.map((t) => ({ ...t, sources: [] })),
    ALSO_CHECKS,
    EVIDENCE_LABELS,
    DIRECTION_LABELS,
    FINDING_RULES: Object.values(FINDING_RULES).map((r) => r.alsoConsider),
    BUILTIN_CORRECTIVES: BUILTIN_CORRECTIVES.map((c) => c.libraryName),
  };
  for (const [name, table] of Object.entries(tables)) {
    it(`${name} has no diagnostic or treatment words`, () => {
      const hits = collectStrings(table).flatMap((s) => bannedWords(s).map((w) => `${w} in "${s}"`));
      expect(hits).toEqual([]);
    });
  }
  it('every muscle-mark wording says possibly', () => {
    expect(Object.values(MARK_WORDS).filter(lacksPossibly)).toEqual([]);
  });
});
