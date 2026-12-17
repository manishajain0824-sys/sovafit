import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// No screen draws its own flat accent bar: every card's accent line is the kit's curved line (Card variants, AccentEdge).
const SRC = join(__dirname, '..', '..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });

describe('accent lines come from the kit', () => {
  const all = files(SRC).map((p) => ({ p: p.slice(SRC.length + 1), s: readFileSync(p, 'utf8') }));
  it('no card uses borderLeftWidth / borderLeftColor for an accent', () => {
    expect(all.filter((f) => /borderLeft(Width|Color)/.test(f.s)).map((f) => f.p)).toEqual(['components/community/comment-thread.tsx']); // the reply elbow, not a card accent
  });
  it('no absolute-positioned accent edge bar', () => {
    expect(all.filter((f) => /edge: \{ position: 'absolute'[^}]*width: \d/.test(f.s)).map((f) => f.p)).toEqual([]);
  });
  it('the card-edge screens use AccentEdge or the kit Card', () => {
    for (const f of ['components/food/meal-group-card.tsx', 'components/food/feedback-card.tsx', 'components/food/week-plan.tsx', 'components/progress/' + 'photos' + '-card.tsx']) {
      expect(all.find((x) => x.p === f)?.s).toContain('<AccentEdge');
    }
    for (const f of ['components/today/today-cards.tsx', 'app/(app)/(tabs)/progress.tsx']) expect(all.find((x) => x.p === f)?.s).toContain('<Card variant="tile"');
  });
});
