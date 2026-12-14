// Clearing the local copies of progress photos touches only the picker, manipulator and URL-cache photo files.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Node = { path: string; deleted: boolean; throws?: boolean };
type Hoisted = { files: Record<string, Node[]>; listThrows: boolean };
const h: Hoisted = vi.hoisted(() => ({ files: {}, listThrows: false }));

vi.mock('expo-file-system', () => {
  class Directory {
    delete() {}
    path: string;
    constructor(base: Directory | string, name?: string) {
      this.path = typeof base === 'string' ? (name ? `${base}/${name}` : base) : `${base.path}/${name ?? ''}`;
    }
    get exists() {
      return this.path === '/cache' || this.path in h.files;
    }
    list() {
      if (h.listThrows) throw new Error('boom');
      if (this.path === '/cache') return ['ImagePicker', 'ImageManipulator', 'other-lib', 'app'].map((n) => new Directory(this, n));
      return (h.files[this.path] ?? []).map((n) => ({
        delete: () => {
          if (n.throws) throw new Error('locked');
          n.deleted = true;
        },
      }));
    }
  }
  return { Directory, Paths: { cache: new Directory('/cache') } };
});

import { clearProgressPhotoCopies } from './progress-photos-local';

const node = (path: string, throws = false): Node => ({ path, deleted: false, throws });
const all = () => Object.values(h.files).flat();

beforeEach(() => {
  h.listThrows = false;
  h.files = {
    '/cache/ImagePicker': [node('a.jpeg'), node('b.jpeg', true), node('c.jpeg')],
    '/cache/ImageManipulator': [node('full.webp'), node('thumb.webp')],
    '/cache/other-lib': [node('keep.bin')],
    '/cache/app/fsCachedData': [node('photo1'), node('photo2')],
    '/cache/app/Other': [node('keep2')],
  };
});

describe('clearProgressPhotoCopies', () => {
  it('removes picked originals, shrunk copies and cached downloads, one stubborn file not stopping the rest', () => {
    clearProgressPhotoCopies();
    const deleted = all().filter((n) => n.deleted).map((n) => n.path);
    expect(deleted.sort()).toEqual(['a.jpeg', 'c.jpeg', 'full.webp', 'photo1', 'photo2', 'thumb.webp']);
  });
  it('never touches other caches or files', () => {
    clearProgressPhotoCopies();
    expect(h.files['/cache/other-lib'][0].deleted).toBe(false);
    expect(h.files['/cache/app/Other'][0].deleted).toBe(false);
  });
  it('never throws, even when the folders cannot be read', () => {
    h.listThrows = true;
    expect(() => clearProgressPhotoCopies()).not.toThrow();
  });
});
