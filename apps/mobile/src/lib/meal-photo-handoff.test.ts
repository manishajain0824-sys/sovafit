import { describe, expect, it } from 'vitest';
import { createMealPhotoHandoff, isAppCacheFile } from './meal-photo-handoff';

const CACHE = 'file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/';
const full = `${CACHE}ImageManipulator/1.webp`;
const thumb = `${CACHE}ImageManipulator/2.webp`;
const picked = { local: { id: 'p1', fullUri: full, thumbUri: thumb, ext: 'webp' as const }, width: 1600, height: 1200 };

describe('isAppCacheFile', () => {
  it('accepts the shrunk copies the app wrote to its cache', () => {
    expect(isAppCacheFile(full, CACHE)).toBe(true);
    expect(isAppCacheFile(full, CACHE.slice(0, -1))).toBe(true);
    expect(isAppCacheFile(full.replace('file:///var/', 'file:///private/var/'), CACHE)).toBe(true);
  });
  it('refuses other app files, other folders, remote URLs and path tricks', () => {
    expect(isAppCacheFile('file:///var/mobile/Containers/Data/Application/ABC/Library/Application Support/RCTAsyncLocalStorage_V1/manifest.json', CACHE)).toBe(false);
    expect(isAppCacheFile(`${CACHE}Other/1.webp`, CACHE)).toBe(false);
    expect(isAppCacheFile(`${CACHE}ImageManipulator/../../Preferences/x.plist`, CACHE)).toBe(false);
    expect(isAppCacheFile(`${CACHE}ImageManipulator/%2e%2e/%2e%2e/x`, CACHE)).toBe(false);
    expect(isAppCacheFile('https://evil.example/x.jpg', CACHE)).toBe(false);
    expect(isAppCacheFile(`${CACHE}ImageManipulator/`, CACHE)).toBe(false);
    expect(isAppCacheFile(full, '')).toBe(false);
  });
});

describe('meal photo hand-off', () => {
  it('passes only an id through the route, and gives back the photo this app run picked', () => {
    const h = createMealPhotoHandoff(() => CACHE);
    const params = h.toParams(picked);
    expect(params).toEqual({ photoId: 'p1' });
    expect(h.fromParams(params)).toEqual(picked);
  });

  it('ignores file or https URIs in the params (a deep link can’t attach a file)', () => {
    const h = createMealPhotoHandoff(() => CACHE);
    expect(h.fromParams({ photoId: 'x', full: 'file:///etc/hosts', thumb: 'https://e.x/t.jpg', ext: 'jpg', w: '1', h: '1' })).toBeNull();
    h.toParams(picked);
    // A known id with other URIs still gives the app's own photo, never the link's.
    expect(h.fromParams({ photoId: 'p1', full: 'file:///etc/hosts' })?.local.fullUri).toBe(full);
  });

  it('refuses a remembered photo that is not in the app cache', () => {
    const h = createMealPhotoHandoff(() => CACHE);
    h.toParams({ ...picked, local: { ...picked.local, id: 'bad', fullUri: 'file:///elsewhere/a.webp' } });
    expect(h.fromParams({ photoId: 'bad' })).toBeNull();
  });

  it('handles missing or repeated params', () => {
    const h = createMealPhotoHandoff(() => CACHE);
    expect(h.fromParams({})).toBeNull();
    expect(h.fromParams({ photoId: ['p1', 'p2'] })).toBeNull();
  });
});
