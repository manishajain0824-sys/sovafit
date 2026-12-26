import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// "N new bests" on Today's done card. The award is saved a few seconds after finish, so the card asks again
// (awards-retry.ts has the timing). The card renders natively, so the wiring is pinned in the source.
const cards = readFileSync(new URL('./today-cards.tsx', import.meta.url), 'utf8');
const start = cards.indexOf('function DoneRow(');
const done = cards.slice(start, cards.indexOf('\nfunction ', start + 1));
const effect = done.slice(done.indexOf('// The award is saved'), done.indexOf('const counts ='));

describe("Today's done card, new bests", () => {
  it('asks again only for this workout and its finish time', () => {
    expect(start).toBeGreaterThan(-1);
    expect(effect).toContain('const finishedAt = log?.finishedAt ?? null;');
    expect(effect).toContain('}, [logId, finishedAt]);');
    expect(effect).toContain('const wait = a ? null : awardRetryDelayMs(finishedAt, Date.now(), attempt);');
    expect(effect).toContain('if (wait !== null) timer = setTimeout(() => read(attempt + 1), wait);');
  });
  it('stops when the card goes away: the timer is cleared and a late answer is dropped before it is shown', () => {
    expect(effect).toMatch(/return \(\) => \{\s*alive = false;\s*clearTimeout\(timer\);\s*\};/);
    const guard = effect.indexOf('if (!alive) return;');
    expect(guard).toBeGreaterThan(-1);
    expect(effect.indexOf('setBests(')).toBeGreaterThan(guard);
    expect(effect.match(/setBests\(/g)).toHaveLength(1);
  });
  it("never shows another workout's count: the count is kept with its workout", () => {
    expect(done).toContain('const [shown, setBests] = useState<{ logId: string; n: number | null } | null>(null);');
    expect(done).toContain('const bests = shown?.logId === logId ? shown.n : null;');
    expect(effect).toContain('setBests({ logId, n: a ? newBestCount(a) : null });');
  });
});
