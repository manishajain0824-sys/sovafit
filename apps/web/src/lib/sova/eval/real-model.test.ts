import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CASES, MEAL_CASES, runSet, SETTINGS_CASES, type EvalModel } from './score';

// Off by default, and never in CI: this calls whatever model the adapter calls, which can cost money (ask the owner
// first). The adapter is a file of your own, kept out of the repo, that default-exports an EvalModel:
//   SOVA_EVAL_REAL=1 SOVA_EVAL_ADAPTER=/path/to/adapter.mjs pnpm --filter web exec vitest run src/lib/sova/eval/real-model.test.ts

const adapter = process.env.SOVA_EVAL_ADAPTER;
const on = process.env.SOVA_EVAL_REAL === '1' && !!adapter && !process.env.CI;

describe.skipIf(!on)('the scored sets on a real model', () => {
  it.each([['workout', CASES], ['meal plan', MEAL_CASES], ['settings', SETTINGS_CASES]] as const)('%s: scores at least 80', { timeout: 600_000 }, async (_, cases) => {
    const { default: model } = (await import(/* @vite-ignore */ pathToFileURL(resolve(adapter!)).href)) as { default: EvalModel };
    const out = await runSet(() => model, cases);
    console.table(out.results.map((r) => ({ case: r.id, score: Math.round(r.score * 100), calls: r.calls, missed: r.missed.join('; ') })));
    console.log(`Score ${out.score} of 100, ${out.calls} model calls`);
    expect(out.score).toBeGreaterThanOrEqual(80);
  });
});
