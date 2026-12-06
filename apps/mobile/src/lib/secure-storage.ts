// Session storage for Supabase Auth.
// SecureStore (Keychain/Keystore) holds only ~2 KB per value and a Supabase session can be larger,
// so we use Supabase's documented "LargeSecureStore" pattern: a random AES-256 key lives in
// SecureStore, and the AES-CTR encrypted session lives in AsyncStorage.
//
// Every write uses a FRESH random key. AES-CTR with a fixed counter start is a stream cipher, so reusing one key
// for two different sessions would leak the XOR of the plaintexts. Format of what we write:
//   `v2:` + hex(AES-CTR(key, 'ok:' + value))   (the `ok:` marker detects a key/ciphertext mismatch)
// Values written by the earlier version (plain hex, no prefix, one long-lived key) are still readable, because the
// key is looked up in SecureStore under the same name either way.
//
// Keychain accessibility: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY. "This device only" keeps the key out of backups that
// restore onto another iPhone (the ciphertext in AsyncStorage would travel, but without its key it is useless), and
// "after first unlock" lets the session refresh while the phone is locked (background uploads, lock-screen card).
// Builds up to 16 saved the key with the default (WHEN_UNLOCKED, which does migrate to a new phone): the first read in
// each app run re-saves the same key with the new accessibility. Operations on one key run one at a time, so that
// re-save can never put back a key a newer write has just replaced.
//
// Memory copy (build 18): supabase-js reads the session through getItem before EVERY request, and each read was a
// Keychain read plus a pure-JS AES decrypt, one at a time. The decrypted value is now kept in memory after the first
// read or any write, so later reads cost nothing. The Keychain + AsyncStorage pair stays the only copy on disk (the
// source of truth on the next launch); the memory copy is replaced by every set, cleared by every remove (supabase
// signOut, an account switch) and dropped whenever a write fails, so the next read goes back to disk. A read that
// could not decrypt (e.g. the Keychain not readable yet) is never remembered, so a later read tries the disk again.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as aesjs from 'aes-js';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

const V2_PREFIX = 'v2:';
const PLAINTEXT_MARKER = 'ok:';

const KEY_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

/** Keys already saved device-only in this app run. */
const migrated = new Set<string>();

const toHex = (bytes: Uint8Array) => aesjs.utils.hex.fromBytes(bytes);

function aes(keyHex: string) {
  return new aesjs.ModeOfOperation.ctr(aesjs.utils.hex.toBytes(keyHex), new aesjs.Counter(1));
}

async function encrypt(key: string, value: string): Promise<string> {
  const keyBytes = getRandomBytes(32);
  const keyHex = toHex(keyBytes);
  // Write the key first: a ciphertext without its key is unreadable (signed out), never a wrong-key read.
  await SecureStore.setItemAsync(key, keyHex, KEY_OPTIONS);
  migrated.add(key);
  const cipher = new aesjs.ModeOfOperation.ctr(keyBytes, new aesjs.Counter(1));
  return V2_PREFIX + toHex(cipher.encrypt(aesjs.utils.utf8.toBytes(PLAINTEXT_MARKER + value)));
}

/** Re-saves a key an older build wrote with the default accessibility. Best effort: the value stays readable either way. */
async function migrateKey(key: string, keyHex: string): Promise<void> {
  if (migrated.has(key)) return;
  try {
    await SecureStore.setItemAsync(key, keyHex, KEY_OPTIONS);
    migrated.add(key);
  } catch {
    // try again on the next read
  }
}

/** Returns the stored value, or null when it cannot be read (the app then simply shows signed-out). */
async function decrypt(key: string, stored: string): Promise<string | null> {
  try {
    const keyHex = await SecureStore.getItemAsync(key);
    if (!keyHex) return null;
    await migrateKey(key, keyHex);
    const isV2 = stored.startsWith(V2_PREFIX);
    const hex = isV2 ? stored.slice(V2_PREFIX.length) : stored;
    const text = aesjs.utils.utf8.fromBytes(aes(keyHex).decrypt(aesjs.utils.hex.toBytes(hex)));
    if (!isV2) return text; // legacy value
    return text.startsWith(PLAINTEXT_MARKER) ? text.slice(PLAINTEXT_MARKER.length) : null;
  } catch {
    return null;
  }
}

/** The last operation queued for each key: the next one starts only after it settles. */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, op: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(op, op);
  const settled = next.catch(() => undefined);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return next;
}

/** Decrypted values already read or written in this app run (null: known to be absent). */
const memory = new Map<string, string | null>();

export const largeSecureStore = {
  getItem(key: string): Promise<string | null> {
    return serial(key, async () => {
      if (memory.has(key)) return memory.get(key) ?? null;
      const encrypted = await AsyncStorage.getItem(key);
      if (!encrypted) {
        memory.set(key, null);
        return null;
      }
      const value = await decrypt(key, encrypted);
      if (value !== null) memory.set(key, value);
      return value;
    });
  },
  setItem(key: string, value: string): Promise<void> {
    return serial(key, async () => {
      memory.delete(key);
      await AsyncStorage.setItem(key, await encrypt(key, value));
      memory.set(key, value);
    });
  },
  removeItem(key: string): Promise<void> {
    return serial(key, async () => {
      memory.delete(key);
      await AsyncStorage.removeItem(key);
      await SecureStore.deleteItemAsync(key);
      migrated.delete(key);
      memory.set(key, null);
    });
  },
  /** Forgets the memory copies (Sign out does this too), so the next read comes from the phone's storage. */
  forgetMemory(): void {
    memory.clear();
  },
};
