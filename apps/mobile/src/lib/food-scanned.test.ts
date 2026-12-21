import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every table call answers with `reply`: here, PostgREST's "table not found" errors.
let hang = false;
let reply: { data: unknown; error: unknown } = { data: null, error: null };
function builder(): Record<string, unknown> {
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'limit', 'single', 'upsert', 'delete']) b[m] = () => b;
  b.then = (ok: (v: typeof reply) => unknown, bad?: (e: unknown) => unknown) => (hang ? new Promise(() => undefined) : Promise.resolve(reply)).then(ok, bad);
  return b;
}
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: { from: () => builder(), functions: { invoke: () => Promise.resolve({ data: null, error: null }) } } }));

const { keepScannedQuietly, readScannedQuietly } = await import('./food-items-api');

const ME = '11111111-1111-4111-8111-111111111111';
const VERSION = '33333333-3333-4333-8333-333333333333';

describe.each([
  ['PGRST205', 'Could not find the table public.scanned_foods in the schema cache'],
  ['42P01', 'relation "public.scanned_foods" does not exist'],
])('when the scanned_foods table is missing (%s)', (code, message) => {
  beforeEach(() => {
    reply = { data: null, error: { code, message } };
  });

  it('a scan is still kept quietly: no throw, false (no "Saved" line)', async () => {
    await expect(keepScannedQuietly(ME, VERSION)).resolves.toBe(false);
  });

  it('the Saved > Foods read is an empty list, not an error', async () => {
    await expect(readScannedQuietly(ME)).resolves.toEqual([]);
  });
});

describe('keeping a scan never waits long', () => {
  it('gives up after the wait when the call hangs', async () => {
    hang = true;
    vi.useFakeTimers();
    const p = keepScannedQuietly(ME, VERSION, 50);
    await vi.advanceTimersByTimeAsync(60);
    await expect(p).resolves.toBe(false);
    vi.useRealTimers();
    hang = false;
  });
});
