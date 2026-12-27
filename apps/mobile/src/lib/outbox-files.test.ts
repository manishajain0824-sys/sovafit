// Sign out / Delete account: every photo this app left on the phone goes, also a label photo the camera wrote to its
// cache folder when the app was closed while it was being read.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLabelPhotos, deleteAllLocalPhotos } from './outbox-files';

const disk = vi.hoisted(() => ({ there: new Set<string>(), deleted: [] as string[], fail: new Set<string>() }));
vi.mock('expo-file-system', () => ({
  File: class {},
  Paths: { cache: 'cache', document: 'documents' },
  Directory: class {
    path: string;
    constructor(base: string, name: string) {
      this.path = `${base}/${name}`;
    }
    get exists() {
      return disk.there.has(this.path);
    }
    create() {
      disk.there.add(this.path);
    }
    delete() {
      if (disk.fail.has(this.path)) throw new Error('in use');
      disk.there.delete(this.path);
      disk.deleted.push(this.path);
    }
  },
}));

beforeEach(() => {
  disk.there = new Set(['documents/message-outbox', 'cache/ImageManipulator', 'cache/ImagePicker', 'cache/Camera', 'cache/other']);
  disk.deleted = [];
  disk.fail = new Set();
});

describe('deleteAllLocalPhotos', () => {
  it('removes the queued photos, the shrunk copies and the camera’s own folder; nothing else', () => {
    deleteAllLocalPhotos();
    expect(disk.deleted).toEqual(['documents/message-outbox', 'cache/ImageManipulator', 'cache/ImagePicker', 'cache/Camera']);
    expect([...disk.there]).toEqual(['cache/other']);
  });

  it('a folder that is not there, or cannot be deleted, never stops the rest', () => {
    disk.there.delete('cache/ImagePicker');
    disk.fail.add('cache/ImageManipulator');
    expect(() => deleteAllLocalPhotos()).not.toThrow();
    expect(disk.deleted).toEqual(['documents/message-outbox', 'cache/Camera']);
  });
});

describe('clearLabelPhotos (app start: a label photo left behind when the app was closed while reading)', () => {
  it('deletes the camera’s own cache folder, and only that one', () => {
    clearLabelPhotos();
    expect(disk.deleted).toEqual(['cache/Camera']);
    expect(disk.there.has('documents/message-outbox')).toBe(true);
  });

  it('does nothing when the folder is not there, and never throws', () => {
    disk.there.delete('cache/Camera');
    clearLabelPhotos();
    expect(disk.deleted).toEqual([]);
    disk.there.add('cache/Camera');
    disk.fail.add('cache/Camera');
    expect(() => clearLabelPhotos()).not.toThrow();
  });
});
