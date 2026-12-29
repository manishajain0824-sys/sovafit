import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));
vi.mock('./label-reader-native', () => ({ labelReader: { available: true } }));

const { LABEL_PHOTO_EVERYONE, labelPhotoOn } = await import('./label-photo-flag');
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('label photo switch', () => {
  const iphone = { ios: true, reader: true };

  it('is for internal accounts only for now (LABEL_PHOTO_EVERYONE is off)', () => {
    expect(LABEL_PHOTO_EVERYONE).toBe(false);
  });

  it('internal accounts get "Photograph the label"; every other client keeps the scanner as it was', () => {
    expect(labelPhotoOn({ everyone: LABEL_PHOTO_EVERYONE, internal: true, ...iphone })).toBe(true);
    expect(labelPhotoOn({ everyone: LABEL_PHOTO_EVERYONE, internal: false, ...iphone })).toBe(false);
  });

  it('rolled out to everyone: every iPhone with the reader gets it, internal or not', () => {
    expect(labelPhotoOn({ everyone: true, internal: false, ...iphone })).toBe(true);
    expect(labelPhotoOn({ everyone: true, internal: true, ...iphone })).toBe(true);
  });

  it('Android stays hidden, also for internal accounts and when rolled out, even if a reader appears there', () => {
    expect(labelPhotoOn({ everyone: false, internal: true, ios: false, reader: true })).toBe(false);
    expect(labelPhotoOn({ everyone: true, internal: true, ios: false, reader: true })).toBe(false);
  });

  it('a build without the reader never gets it', () => {
    expect(labelPhotoOn({ everyone: true, internal: true, ios: true, reader: false })).toBe(false);
  });

  it('an account whose internal answer is not known yet counts as not internal (useInternalAccount says false until it knows)', () => {
    const flag = read('./label-photo-flag.ts');
    expect(flag).toContain("labelPhotoOn({ everyone: LABEL_PHOTO_EVERYONE, internal: useInternalAccount(), ios: Platform.OS === 'ios', reader: labelReader.available })");
    const internal = read('./logger-v2-flag.ts');
    const hook = internal.slice(internal.indexOf('export function useInternalAccount(): boolean {'), internal.indexOf('/** This build:'));
    expect(hook).toContain('if (!userId) return false;');
    expect(hook).toContain('return internalCache.get(userId) ?? false;');
  });

  it('the scanner and the label camera ask the switch, never the reader by itself', () => {
    for (const screen of ['../app/(app)/food/scan.tsx', '../app/(app)/food/label.tsx']) {
      const src = read(screen);
      expect(src).toContain('const labelPhoto = useLabelPhoto();');
      expect(src).not.toContain('labelReader');
    }
  });
});
