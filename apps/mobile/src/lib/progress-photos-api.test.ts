// Progress photos API: the files the database returns are removed from Storage after a delete or an opt-out, a refused
// add removes what it uploaded, and refusals come back as friendly errors.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Err = { code?: string; message: string; hint?: string; statusCode?: string } | null;
type Hoisted = {
  calls: Array<[string, ...unknown[]]>;
  rpc: Record<string, { data: unknown; error: Err }>;
  uploadError: Record<string, Err>;
  removeError: Err;
  removeThrows: boolean;
  listData: Array<{ name: string; created_at: string }>;
  paused: number;
  clears: number;
};
const h: Hoisted = vi.hoisted(() => ({
  calls: [],
  rpc: {},
  uploadError: {},
  removeError: null,
  removeThrows: false,
  listData: [],
  paused: 0,
  clears: 0,
}));

vi.mock('./progress-photos-local', () => ({ clearProgressPhotoCopies: () => void h.clears++ }));
vi.mock('./error-reporting', () => ({ reportError: () => undefined }));
vi.mock('./access', async (orig) => ({ ...(await orig<typeof import('./access')>()), reportPausedRefusal: () => void h.paused++ }));
vi.mock('./supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      h.calls.push(['rpc', name, args]);
      return Promise.resolve(h.rpc[name] ?? { data: null, error: null });
    },
    storage: {
      from: (bucket: string) => ({
        upload: (path: string) => {
          h.calls.push(['upload', bucket, path]);
          return Promise.resolve({ data: {}, error: h.uploadError[path] ?? null });
        },
        remove: (paths: string[]) => {
          h.calls.push(['remove', bucket, paths]);
          if (h.removeThrows) return Promise.reject(new TypeError('Network request failed'));
          return Promise.resolve({ data: [], error: h.removeError });
        },
        list: (folder: string) => {
          h.calls.push(['list', bucket, folder]);
          return Promise.resolve({ data: h.listData, error: null });
        },
      }),
    },
  },
}));
vi.stubGlobal('fetch', () => Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) }));

import { addProgressPhoto, deleteProgressPhoto, sweepStrayPhotoFiles, turnOffProgressPhotos, turnOnProgressPhotos } from './progress-photos-api';
import { PHOTO_ERROR_COPY, ProgressPhotoError, STRAY_FILE_AGE_MS } from './progress-photos-logic';

const WS = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';
const ID = '33333333-3333-4333-8333-333333333333';
const PHOTO = `${WS}/${ME}/${ID}.webp`;
const THUMB = `${WS}/${ME}/${ID}-thumb.webp`;
const newPhoto = { id: ID, fullUri: 'file:///full.webp', thumbUri: 'file:///thumb.webp', ext: 'webp' as const };

const removes = () => h.calls.filter((c) => c[0] === 'remove');

beforeEach(() => {
  h.clears = 0;
  h.calls.length = 0;
  h.rpc = {};
  h.uploadError = {};
  h.removeError = null;
  h.removeThrows = false;
  h.listData = [];
  h.paused = 0;
});

describe('local copies', () => {
  const clears = () => h.clears;
  it('are cleared after a delete, a turn off and a successful upload', async () => {
    await deleteProgressPhoto(ID);
    await turnOffProgressPhotos(WS);
    await addProgressPhoto(WS, ME, newPhoto, 'front', '2026-12-14');
    expect(clears()).toBe(3);
  });
  it('are kept when the delete, turn off or add is refused', async () => {
    h.rpc = {
      delete_progress_photo: { data: null, error: { code: 'P0001', message: 'x' } },
      revoke_progress_photo_consent: { data: null, error: { code: 'P0001', message: 'x' } },
      add_progress_photo: { data: null, error: { code: 'P0001', message: 'x' } },
    };
    await expect(deleteProgressPhoto(ID)).rejects.toBeDefined();
    await expect(turnOffProgressPhotos(WS)).rejects.toBeDefined();
    await expect(addProgressPhoto(WS, ME, newPhoto, 'front', '2026-12-14')).rejects.toBeDefined();
    expect(clears()).toBe(0);
  });
});

describe('deleteProgressPhoto', () => {
  it('removes the two files the database returns, after the delete', async () => {
    h.rpc.delete_progress_photo = { data: [PHOTO, THUMB], error: null };
    await expect(deleteProgressPhoto(ID)).resolves.toEqual({ filesRemoved: true });
    expect(h.calls).toEqual([
      ['rpc', 'delete_progress_photo', { p_id: ID }],
      ['remove', 'progress-photos', [PHOTO, THUMB]],
    ]);
  });
  it('says when the files could not be removed (no signal), without failing the delete', async () => {
    h.rpc.delete_progress_photo = { data: [PHOTO, THUMB], error: null };
    h.removeThrows = true;
    await expect(deleteProgressPhoto(ID)).resolves.toEqual({ filesRemoved: false });
  });
  it('removes nothing when the delete is refused', async () => {
    h.rpc.delete_progress_photo = { data: null, error: { code: '42501', message: 'Photo not found.' } };
    await expect(deleteProgressPhoto(ID)).rejects.toMatchObject({ code: 'not_found' });
    expect(removes()).toEqual([]);
  });
});

describe('turnOffProgressPhotos', () => {
  it('opts out, then removes every file the database returns', async () => {
    const files = [PHOTO, THUMB, `${WS}/${ME}/b.jpg`, `${WS}/${ME}/b-thumb.jpg`];
    h.rpc.revoke_progress_photo_consent = { data: files, error: null };
    await expect(turnOffProgressPhotos(WS)).resolves.toEqual({ filesRemoved: true });
    expect(h.calls).toEqual([
      ['rpc', 'revoke_progress_photo_consent', { p_workspace_id: WS }],
      ['remove', 'progress-photos', files],
    ]);
  });
  it('calls no remove when there were no photos', async () => {
    h.rpc.revoke_progress_photo_consent = { data: [], error: null };
    await turnOffProgressPhotos(WS);
    expect(removes()).toEqual([]);
  });
});

describe('turnOnProgressPhotos', () => {
  it('opts in for the workspace', async () => {
    await turnOnProgressPhotos(WS);
    expect(h.calls).toEqual([['rpc', 'give_progress_photo_consent', { p_workspace_id: WS }]]);
  });
  it('a paused client gets the friendly words and the paused screen', async () => {
    h.rpc.give_progress_photo_consent = { data: null, error: { code: 'PT429', message: 'client_paused' } };
    await expect(turnOnProgressPhotos(WS)).rejects.toMatchObject({ code: 'paused', message: PHOTO_ERROR_COPY.paused });
    expect(h.paused).toBe(1);
  });
});

describe('addProgressPhoto', () => {
  it('uploads the photo and thumbnail into the client’s folder, then adds it', async () => {
    await addProgressPhoto(WS, ME, newPhoto, 'front', '2026-12-14', new Date('2026-12-14T09:00:00Z'));
    expect(h.calls).toEqual([
      ['upload', 'progress-photos', PHOTO],
      ['upload', 'progress-photos', THUMB],
      [
        'rpc',
        'add_progress_photo',
        { p_workspace_id: WS, p_id: ID, p_angle: 'front', p_taken_at: '2026-12-14T09:00:00.000Z', p_taken_on: '2026-12-14', p_ext: 'webp' },
      ],
    ]);
  });
  it('removes the uploaded files when the add is refused', async () => {
    h.rpc.add_progress_photo = { data: null, error: { code: '23505', message: 'x', hint: 'angle_taken' } };
    await expect(addProgressPhoto(WS, ME, newPhoto, 'front', '2026-12-14')).rejects.toMatchObject({ code: 'angle_taken' });
    expect(removes()).toEqual([['remove', 'progress-photos', [PHOTO, THUMB]]]);
  });
  it('maps the 160-file cap from the upload and removes nothing it did not upload', async () => {
    h.uploadError[PHOTO] = { statusCode: '400', message: 'Too many photo files. Delete some old photos first.' };
    const e = await addProgressPhoto(WS, ME, newPhoto, 'side', '2026-12-14').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProgressPhotoError);
    expect((e as ProgressPhotoError).code).toBe('too_many_files');
    expect(h.calls.some((c) => c[0] === 'rpc')).toBe(false);
    expect(removes()).toEqual([]);
  });
  it('no signal: offline, nothing added, the half upload removed', async () => {
    h.uploadError[THUMB] = { message: 'TypeError: Network request failed' };
    await expect(addProgressPhoto(WS, ME, newPhoto, 'back', '2026-12-14')).rejects.toMatchObject({ code: 'offline' });
    expect(h.calls.some((c) => c[0] === 'rpc')).toBe(false);
    expect(removes()).toEqual([['remove', 'progress-photos', [PHOTO]]]);
  });
  it('a paused client is told and sees the paused screen', async () => {
    h.uploadError[PHOTO] = { statusCode: '403', message: 'client_paused' };
    await expect(addProgressPhoto(WS, ME, newPhoto, 'front', '2026-12-14')).rejects.toMatchObject({ code: 'paused' });
    expect(h.paused).toBe(1);
  });
});

describe('sweepStrayPhotoFiles', () => {
  it('removes old files no photo uses (a remove that failed earlier)', async () => {
    const now = Date.parse('2026-12-14T12:00:00Z');
    const old = new Date(now - STRAY_FILE_AGE_MS - 1).toISOString();
    h.listData = [
      { name: `${ID}.webp`, created_at: old },
      { name: `${ID}-thumb.webp`, created_at: old },
    ];
    await expect(sweepStrayPhotoFiles(WS, ME, [], now)).resolves.toBe(2);
    expect(removes()).toEqual([['remove', 'progress-photos', [PHOTO, THUMB]]]);
  });
});
