import * as aesjs from 'aes-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const asyncStore = new Map<string, string>();
const secureStore = new Map<string, string>();
/** The Keychain accessibility each key was last written with (undefined = expo-secure-store's default, WHEN_UNLOCKED). */
const accessibility = new Map<string, string | undefined>();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(asyncStore.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void asyncStore.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void asyncStore.delete(k)),
  },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: (k: string) => Promise.resolve(secureStore.get(k) ?? null),
  setItemAsync: (k: string, v: string, o?: { keychainAccessible?: string }) => {
    secureStore.set(k, v);
    accessibility.set(k, o?.keychainAccessible);
    return Promise.resolve();
  },
  deleteItemAsync: (k: string) => Promise.resolve(void secureStore.delete(k)),
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
}));
let counter = 0;
vi.mock('expo-crypto', () => ({
  // Deterministic but different on every call.
  getRandomBytes: (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + ++counter) % 256),
}));

import { largeSecureStore } from './secure-storage';

/** A new app run: nothing is remembered in memory, everything is read from the phone's storage again. */
const relaunch = () => largeSecureStore.forgetMemory();

beforeEach(() => {
  relaunch();
  asyncStore.clear();
  secureStore.clear();
  accessibility.clear();
});

describe('largeSecureStore', () => {
  it('round-trips a value larger than the SecureStore limit', async () => {
    const value = JSON.stringify({ access_token: 'x'.repeat(5000) });
    await largeSecureStore.setItem('session', value);
    expect(await largeSecureStore.getItem('session')).toBe(value);
    expect(asyncStore.get('session')).not.toContain('access_token');
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBe(value);
  });

  it('uses a fresh key for every write', async () => {
    await largeSecureStore.setItem('session', 'one');
    const first = secureStore.get('session');
    const firstCipher = asyncStore.get('session');
    await largeSecureStore.setItem('session', 'one');
    expect(secureStore.get('session')).not.toBe(first);
    expect(asyncStore.get('session')).not.toBe(firstCipher);
    expect(await largeSecureStore.getItem('session')).toBe('one');
  });

  it('still reads a value written by the old scheme (plain hex, one stored key)', async () => {
    const keyHex = 'ab'.repeat(32);
    secureStore.set('session', keyHex);
    const cipher = new aesjs.ModeOfOperation.ctr(aesjs.utils.hex.toBytes(keyHex), new aesjs.Counter(1));
    asyncStore.set('session', aesjs.utils.hex.fromBytes(cipher.encrypt(aesjs.utils.utf8.toBytes('{"legacy":true}'))));
    expect(await largeSecureStore.getItem('session')).toBe('{"legacy":true}');
    // The next write upgrades it to the new format.
    await largeSecureStore.setItem('session', 'new');
    expect(asyncStore.get('session')?.startsWith('v2:')).toBe(true);
    expect(await largeSecureStore.getItem('session')).toBe('new');
  });

  it('returns null (signed out) when the key is gone or the data is corrupt, without throwing', async () => {
    await largeSecureStore.setItem('session', 'value');
    secureStore.delete('session');
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBeNull();

    await largeSecureStore.setItem('session', 'value');
    secureStore.set('session', 'cd'.repeat(32)); // wrong key
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBeNull();

    secureStore.set('session', 'ab'.repeat(32));
    asyncStore.set('session', 'v2:not-hex!!');
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBeNull();
  });

  it('removeItem clears both stores', async () => {
    await largeSecureStore.setItem('session', 'value');
    await largeSecureStore.removeItem('session');
    expect(asyncStore.has('session')).toBe(false);
    expect(secureStore.has('session')).toBe(false);
    expect(await largeSecureStore.getItem('session')).toBeNull();
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBeNull();
  });

  it('writes the key device-only, usable after first unlock (never restored onto another iPhone; background refresh works)', async () => {
    await largeSecureStore.setItem('session', 'value');
    expect(accessibility.get('session')).toBe('AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY');
  });

  it('moves a key an older build saved with the default accessibility to device-only on first read, keeping the value', async () => {
    const keyHex = 'ab'.repeat(32);
    secureStore.set('old-session', keyHex);
    accessibility.set('old-session', undefined);
    const cipher = new aesjs.ModeOfOperation.ctr(aesjs.utils.hex.toBytes(keyHex), new aesjs.Counter(1));
    asyncStore.set('old-session', 'v2:' + aesjs.utils.hex.fromBytes(cipher.encrypt(aesjs.utils.utf8.toBytes('ok:kept'))));
    expect(await largeSecureStore.getItem('old-session')).toBe('kept');
    expect(secureStore.get('old-session')).toBe(keyHex);
    expect(accessibility.get('old-session')).toBe('AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY');
    expect(await largeSecureStore.getItem('old-session')).toBe('kept');
  });

  it('runs operations on one key one at a time, so the migration never puts back a key a newer write replaced', async () => {
    await largeSecureStore.setItem('race', 'first');
    const [read] = await Promise.all([largeSecureStore.getItem('race'), largeSecureStore.setItem('race', 'second')]);
    expect(read).toBe('first');
    expect(await largeSecureStore.getItem('race')).toBe('second');
  });
});

describe('largeSecureStore: memory copy (build 18)', () => {
  /** Counts reads of the phone's storage, to prove repeat reads skip the Keychain and the decrypt. */
  async function countingReads<T>(run: () => Promise<T>): Promise<{ result: T; keychainReads: number }> {
    const store = await import('expo-secure-store');
    const spy = vi.spyOn(store, 'getItemAsync');
    try {
      const result = await run();
      return { result, keychainReads: spy.mock.calls.length };
    } finally {
      spy.mockRestore();
    }
  }

  it('reads the Keychain once per app run, then answers from memory', async () => {
    await largeSecureStore.setItem('session', 'value');
    relaunch();
    const { result, keychainReads } = await countingReads(async () => {
      const reads = await Promise.all(Array.from({ length: 20 }, () => largeSecureStore.getItem('session')));
      return reads;
    });
    expect(result.every((r) => r === 'value')).toBe(true);
    expect(keychainReads).toBe(1);
  });

  it('a write replaces the memory copy and the disk copy alike', async () => {
    await largeSecureStore.setItem('session', 'first');
    expect(await largeSecureStore.getItem('session')).toBe('first');
    await largeSecureStore.setItem('session', 'second');
    expect(await largeSecureStore.getItem('session')).toBe('second');
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBe('second');
  });

  it('remove (sign out, account switch) clears the memory copy too', async () => {
    await largeSecureStore.setItem('session', 'user-a');
    expect(await largeSecureStore.getItem('session')).toBe('user-a');
    await largeSecureStore.removeItem('session');
    expect(await largeSecureStore.getItem('session')).toBeNull();
    // The next account signs in: its session is read, never the last one's.
    await largeSecureStore.setItem('session', 'user-b');
    expect(await largeSecureStore.getItem('session')).toBe('user-b');
  });

  it('a failed write drops the memory copy, so the next read goes back to the phone storage', async () => {
    await largeSecureStore.setItem('session', 'old');
    const async = (await import('@react-native-async-storage/async-storage')).default;
    const spy = vi.spyOn(async, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(largeSecureStore.setItem('session', 'new')).rejects.toThrow('disk full');
    spy.mockRestore();
    // The key was replaced but the ciphertext wasn't: the disk now reads as signed out, and so does memory.
    expect(await largeSecureStore.getItem('session')).toBeNull();
  });

  it('never remembers a read that could not be decrypted (the Keychain may be readable a moment later)', async () => {
    await largeSecureStore.setItem('session', 'value');
    const keyHex = secureStore.get('session')!;
    secureStore.delete('session');
    relaunch();
    expect(await largeSecureStore.getItem('session')).toBeNull();
    secureStore.set('session', keyHex);
    expect(await largeSecureStore.getItem('session')).toBe('value');
  });

  it('keeps separate keys apart', async () => {
    await largeSecureStore.setItem('a', '1');
    await largeSecureStore.setItem('b', '2');
    expect(await largeSecureStore.getItem('a')).toBe('1');
    expect(await largeSecureStore.getItem('b')).toBe('2');
    await largeSecureStore.removeItem('a');
    expect(await largeSecureStore.getItem('a')).toBeNull();
    expect(await largeSecureStore.getItem('b')).toBe('2');
  });
});
