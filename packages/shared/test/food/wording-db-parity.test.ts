// The banned words are checked twice: in day-feedback.ts and in save_nutrition_wording (migration 20261214100000).
// The two lists must stay equal, or a coach could save a line the app would refuse (or the reverse).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BANNED_WORDS, FEEDBACK_KEYS, WORDING_BODY_MAX, WORDING_TITLE_MAX } from '../../src/food/day-feedback';

const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261214100000_n3_feedback_wording.sql'), 'utf8');

describe('wording rules match the database', () => {
  it('same banned words', () => {
    const m = /v_banned text\[\] := array\[([^\]]*)\]/.exec(sql);
    expect(m).not.toBeNull();
    const words = [...m![1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]);
    expect(words).toEqual([...BANNED_WORDS]);
  });
  it('same keys and limits', () => {
    for (const k of FEEDBACK_KEYS) expect(sql).toContain(`'${k}'`);
    expect(sql).toContain(`char_length(v_title) > ${WORDING_TITLE_MAX} or char_length(v_body) > ${WORDING_BODY_MAX}`);
  });
});
