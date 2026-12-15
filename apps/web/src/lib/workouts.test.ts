import { describe, expect, it, vi } from 'vitest';
import { loadWorkoutDocs } from './workouts';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';

describe('loadWorkoutDocs', () => {
  it('uses one query for many ids and skips invalid ids', async () => {
    const inFn = vi.fn().mockResolvedValue({ data: [], error: null });
    const select = vi.fn().mockReturnValue({ in: inFn });
    const from = vi.fn().mockReturnValue({ select });
    const out = await loadWorkoutDocs({ from } as never, [ID1, ID2, 'nope', ID1]);
    expect(from).toHaveBeenCalledTimes(1);
    expect(inFn).toHaveBeenCalledWith('id', [ID1, ID2]);
    expect(out).toEqual([]);
  });
  it('makes no query for no ids', async () => {
    const from = vi.fn();
    expect(await loadWorkoutDocs({ from } as never, [])).toEqual([]);
    expect(from).not.toHaveBeenCalled();
  });
  it('throws on a query error', async () => {
    const from = vi.fn().mockReturnValue({ select: () => ({ in: () => Promise.resolve({ data: null, error: { message: 'boom' } }) }) });
    await expect(loadWorkoutDocs({ from } as never, [ID1])).rejects.toThrow('boom');
  });
});
