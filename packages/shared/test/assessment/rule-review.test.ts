import { describe, expect, it } from 'vitest';
import { BUILTIN_CORRECTIVES } from '../../src/assessment/correctives';
import { CORRECTIVE_REVIEW, FINDING_RULE_REVIEW, isDraftCorrective, isDraftRule, type RuleReview } from '../../src/assessment/rule-review';
import { FINDING_RULES } from '../../src/assessment/rules';

describe('rule review records', () => {
  it('has one for every finding rule and built-in, and no leftovers', () => {
    expect(Object.keys(FINDING_RULE_REVIEW).sort()).toEqual(Object.keys(FINDING_RULES).sort());
    expect(Object.keys(CORRECTIVE_REVIEW).sort()).toEqual(BUILTIN_CORRECTIVES.map((b) => b.key).sort());
  });

  it('records a reviewer with a date, or nothing', () => {
    for (const r of [...Object.values(FINDING_RULE_REVIEW), ...Object.values(CORRECTIVE_REVIEW)]) {
      if (r) expect([r.reviewer.length > 0, /^\d{4}-\d{2}-\d{2}$/.test(r.reviewedOn)]).toEqual([true, true]);
    }
  });

  it('is a draft until signed, and unknown ids are drafts', () => {
    const cases = [
      [CORRECTIVE_REVIEW, BUILTIN_CORRECTIVES[0]!.key, isDraftCorrective],
      [FINDING_RULE_REVIEW, Object.keys(FINDING_RULES)[0]!, isDraftRule],
    ] as const;
    for (const [records, id, isDraft] of cases) {
      const mutable = records as Record<string, RuleReview>;
      const before = mutable[id]!;
      try {
        mutable[id] = null;
        expect(isDraft(id)).toBe(true);
        mutable[id] = { reviewer: 'A coach', reviewedOn: '2026-12-15' };
        expect(isDraft(id)).toBe(false);
      } finally {
        mutable[id] = before;
      }
      expect(isDraft('no_such_id')).toBe(true);
    }
  });
});
