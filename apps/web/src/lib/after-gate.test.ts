import { describe, expect, it } from 'vitest';
import { held } from './after-gate';

describe('held', () => {
  it('gives the result when asked', async () => {
    const take = await held(Promise.resolve(42));
    expect(take()).toBe(42);
  });

  it('holds an error back until the result is asked for, so a page that is not found never throws it', async () => {
    const take = await held(Promise.reject(new Error('reads failed')));
    expect(take).toThrow('reads failed');
  });
});
