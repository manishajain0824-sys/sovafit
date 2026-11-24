import { describe, expect, it } from 'vitest';
import {
  PROFILE_PHOTO_EDGE,
  optimistically,
  PROFILE_THUMB_EDGE,
  allProfilePhotoPaths,
  profilePhotoA11y,
  profilePhotoInitials,
  profilePhotoOptions,
  profilePhotoPaths,
  profilePhotoSheet,
  profilePhotoSizes,
  staleProfilePhotoPaths,
} from './profile-photo-logic';

const ME = '6f1c2a5e-8f0b-4c1d-9a3e-2b7d4e5f6a70';

describe('profile photo sheet', () => {
  it('offers take and choose, then Cancel, when there is no photo', () => {
    expect(profilePhotoOptions(false).map((o) => o.label)).toEqual(['Take photo', 'Choose photo', 'Cancel']);
    expect(profilePhotoOptions(false).some((o) => o.key === 'remove')).toBe(false);
  });
  it('adds a red Remove photo when a photo is set', () => {
    const options = profilePhotoOptions(true);
    expect(options.map((o) => o.label)).toEqual(['Take photo', 'Choose photo', 'Remove photo', 'Cancel']);
    expect(options.find((o) => o.key === 'remove')?.style).toBe('destructive');
    expect(options.at(-1)).toEqual({ key: 'cancel', label: 'Cancel', style: 'cancel' });
  });
  it('gives the iOS action sheet its indexes', () => {
    expect(profilePhotoSheet(false)).toEqual({
      title: 'Profile photo',
      options: ['Take photo', 'Choose photo', 'Cancel'],
      keys: ['take', 'choose', 'cancel'],
      cancelButtonIndex: 2,
      destructiveButtonIndex: undefined,
    });
    expect(profilePhotoSheet(true)).toMatchObject({ cancelButtonIndex: 3, destructiveButtonIndex: 2 });
  });
});

describe('profile photo storage paths', () => {
  it('uses the coach photo convention: {user id}/avatar.ext plus avatar-thumb.ext', () => {
    expect(profilePhotoPaths(ME, 'webp')).toEqual({ full: `${ME}/avatar.webp`, thumb: `${ME}/avatar-thumb.webp` });
    expect(profilePhotoPaths(ME, 'jpg')).toEqual({ full: `${ME}/avatar.jpg`, thumb: `${ME}/avatar-thumb.jpg` });
  });
  it('lists the other format’s files, to clean up after a save', () => {
    expect(staleProfilePhotoPaths(ME, 'webp')).toEqual([`${ME}/avatar.jpg`, `${ME}/avatar-thumb.jpg`]);
    expect(staleProfilePhotoPaths(ME, 'jpg')).toEqual([`${ME}/avatar.webp`, `${ME}/avatar-thumb.webp`]);
  });
  it('lists every file Remove deletes', () => {
    expect(allProfilePhotoPaths(ME)).toEqual([`${ME}/avatar.webp`, `${ME}/avatar-thumb.webp`, `${ME}/avatar.jpg`, `${ME}/avatar-thumb.jpg`]);
  });
  it('refuses a missing user id (never writes outside a folder)', () => {
    expect(() => profilePhotoPaths('', 'webp')).toThrow();
    expect(() => allProfilePhotoPaths('')).toThrow();
  });
});

describe('profile photo sizes', () => {
  it('shrinks the square crop to 512 px with a 256 px thumbnail', () => {
    expect(PROFILE_PHOTO_EDGE).toBe(512);
    expect(PROFILE_THUMB_EDGE).toBe(256);
    expect(profilePhotoSizes(3024, 3024)).toEqual({ full: { width: 512, height: 512 }, thumb: { width: 256, height: 256 } });
  });
  it('never enlarges a small photo', () => {
    expect(profilePhotoSizes(200, 200)).toEqual({ full: { width: 200, height: 200 }, thumb: { width: 200, height: 200 } });
  });
  it('keeps a non-square picture’s shape', () => {
    expect(profilePhotoSizes(1024, 768).full).toEqual({ width: 512, height: 384 });
  });
});

describe('profile photo labels', () => {
  it('shows initials from the name, else the email', () => {
    expect(profilePhotoInitials('Vera Kim', 'vera@example.com')).toBe('VK');
    expect(profilePhotoInitials(null, 'vera@example.com')).toBe('V');
  });
  it('names the control and says what a double-tap does', () => {
    expect(profilePhotoA11y(false)).toEqual({ label: 'Profile photo', hint: 'Take or choose a profile photo' });
    expect(profilePhotoA11y(true)).toEqual({ label: 'Profile photo', hint: 'Change or remove your profile photo' });
  });
});

describe('optimistic photo change', () => {
  it('shows the new state at once and keeps it when the save works', async () => {
    const shown: string[] = [];
    const result = await optimistically((s: string) => shown.push(s), 'old', 'new', () => Promise.resolve('saved'));
    expect(shown).toEqual(['new', 'saved']);
    expect(result).toBe('saved');
  });
  it('goes back to the old state and rethrows when the save fails', async () => {
    const shown: string[] = [];
    await expect(
      optimistically((s: string) => shown.push(s), 'old', 'new', () => Promise.reject(new Error('upload failed'))),
    ).rejects.toThrow('upload failed');
    expect(shown).toEqual(['new', 'old']);
  });
});
