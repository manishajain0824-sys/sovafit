// Clearing a progress photo's local files removes exactly the files it is given, and only inside the app cache.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Hoisted = { present: Set<string>; deleted: string[]; locked: Set<string> };
const h: Hoisted = vi.hoisted(() => ({ present: new Set<string>(), deleted: [], locked: new Set<string>() }));

vi.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///app/Library/Caches/' } },
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return h.present.has(this.uri);
    }
    delete() {
      if (h.locked.has(this.uri)) throw new Error('locked');
      h.present.delete(this.uri);
      h.deleted.push(this.uri);
    }
  },
}));

import { clearPhotoFiles } from './progress-photos-local';

const C = 'file:///app/Library/Caches/';
const own = [`${C}ImagePicker/orig.jpeg`, `${C}ImageManipulator/full.webp`, `${C}ImageManipulator/thumb.webp`];
const others = [`${C}ImagePicker/draft.jpeg`, `${C}ImageManipulator/meal.webp`, `${C}ImageManipulator/queued-message.webp`, `${C}other/keep.bin`];

beforeEach(() => {
  h.deleted = [];
  h.locked = new Set();
  h.present = new Set([...own, ...others, 'file:///app/Documents/message-outbox/x.webp']);
});

describe('clearPhotoFiles', () => {
  it('removes only the files it is given', () => {
    clearPhotoFiles(own);
    expect(h.deleted.sort()).toEqual([...own].sort());
    for (const o of others) expect(h.present.has(o)).toBe(true);
  });
  it('leaves files outside the app cache alone', () => {
    clearPhotoFiles(['file:///app/Documents/message-outbox/x.webp', 'file:///elsewhere/y.jpg']);
    expect(h.deleted).toEqual([]);
  });
  it('skips missing values, never throws, and one locked file does not stop the rest', () => {
    h.locked.add(own[0]);
    expect(() => clearPhotoFiles([undefined, null, '', ...own])).not.toThrow();
    expect(h.deleted.sort()).toEqual([own[1], own[2]].sort());
  });
});
