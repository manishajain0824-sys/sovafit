// deleteMealIfEmpty hands the answer's HTTP status on with its error: the food queue tells "signed out, try again
// later" (401) from a refusal by that status, as it does for every other meal call (food-api.ts).
import { describe, expect, it } from 'vitest';
import { deleteMealIfEmpty } from './food-queries';

type Answer = { data: unknown; error: { message: string; code?: string } | null; status: number };

/** A stand-in client: every step of a query returns the same chain, and awaiting it gives the next answer. */
function fakeDb(answers: Answer[]) {
  const chain: object = new Proxy(
    {},
    { get: (_t, step) => (step === 'then' ? (done: (a: Answer | undefined) => unknown) => Promise.resolve(answers.shift()).then(done) : () => chain) },
  );
  return chain as Parameters<typeof deleteMealIfEmpty>[0];
}
const signedOut = { message: 'JWT expired', code: 'PGRST301' };
const emptyMeal = { data: { updated_at: '2026-12-25T10:00:00Z', meal_items: [] }, error: null, status: 200 };

describe('deleteMealIfEmpty', () => {
  it('hands on the status when the read was answered "signed out"', async () => {
    expect(await deleteMealIfEmpty(fakeDb([{ data: null, error: signedOut, status: 401 }]), 'm1')).toEqual({ ...signedOut, status: 401 });
  });
  it('hands on the status when the delete was answered "signed out"', async () => {
    expect(await deleteMealIfEmpty(fakeDb([emptyMeal, { data: null, error: signedOut, status: 401 }]), 'm1')).toEqual({ ...signedOut, status: 401 });
  });
  it('gives no error for a meal that is gone, one with foods (not deleted), and an empty one that was deleted', async () => {
    expect(await deleteMealIfEmpty(fakeDb([{ data: null, error: null, status: 200 }]), 'm1')).toBeNull();
    const kept = [{ data: { updated_at: 'x', meal_items: [{ id: 'i1' }] }, error: null, status: 200 }, { data: null, error: signedOut, status: 401 }];
    expect(await deleteMealIfEmpty(fakeDb(kept), 'm1')).toBeNull();
    expect(kept).toHaveLength(1); // no delete was sent
    expect(await deleteMealIfEmpty(fakeDb([emptyMeal, { data: null, error: null, status: 204 }]), 'm1')).toBeNull();
  });
});
