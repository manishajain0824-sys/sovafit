import { afterEach, describe, expect, it, vi } from 'vitest';
import { setFlash, takeFlash } from './flash';

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('flash message', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is taken once', () => {
    vi.stubGlobal('window', { sessionStorage: memoryStorage() });
    setFlash('Saved Legs.');
    expect(takeFlash()).toBe('Saved Legs.');
    expect(takeFlash()).toBeNull();
  });

  it('blocked storage means no message, never an error', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => undefined,
    };
    vi.stubGlobal('window', { sessionStorage: blocked });
    expect(() => setFlash('Saved Legs.')).not.toThrow();
    expect(takeFlash()).toBeNull();
  });
});
