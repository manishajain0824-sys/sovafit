import { describe, expect, it } from 'vitest';
import {
  PHOTO_ERROR_COPY,
  PROGRESS_PHOTO_MAX_BYTES,
  PhotoTooBigError,
  STRAY_FILE_AGE_MS,
  afterRemoveMessage,
  canAddPhotos,
  canTurnOff,
  showPausedPhotosRow,
  daysWithToday,
  groupByDay,
  photoErrorCode,
  photoPaths,
  photosMode,
  strayFiles,
  toPhotoError,
  underLimit,
  type ProgressPhoto,
} from './progress-photos-logic';

const WS = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';

const photo = (id: string, takenOn: string, angle: ProgressPhoto['angle']): ProgressPhoto => {
  const p = photoPaths(WS, ME, id, 'webp');
  return { id, angle, takenOn, takenAt: `${takenOn}T09:00:00Z`, photoPath: p.photo, thumbPath: p.thumb };
};

describe('underLimit (compress retry)', () => {
  it('keeps the first copy when it fits', async () => {
    const tried: number[] = [];
    const out = await underLimit((q) => {
      tried.push(q);
      return Promise.resolve({ uri: `f-${q}` });
    }, () => 500_000, PROGRESS_PHOTO_MAX_BYTES);
    expect(tried).toEqual([0.82]);
    expect(out).toEqual({ uri: 'f-0.82', bytes: 500_000 });
  });
  it('retries at a lower quality while the file is over 1 MB', async () => {
    const sizes: Record<string, number> = { 'f-0.82': 1_400_000, 'f-0.65': 1_100_000, 'f-0.5': 900_000 };
    const tried: number[] = [];
    const out = await underLimit((q) => {
      tried.push(q);
      return Promise.resolve({ uri: `f-${q}` });
    }, (u) => sizes[u] ?? 0, PROGRESS_PHOTO_MAX_BYTES);
    expect(tried).toEqual([0.82, 0.65, 0.5]);
    expect(out.bytes).toBe(900_000);
  });
  it('accepts exactly 1 MB', async () => {
    const out = await underLimit(() => Promise.resolve({ uri: 'x' }), () => PROGRESS_PHOTO_MAX_BYTES, PROGRESS_PHOTO_MAX_BYTES);
    expect(out.bytes).toBe(PROGRESS_PHOTO_MAX_BYTES);
  });
  it('gives up with PhotoTooBigError when even the lowest quality is too big', async () => {
    await expect(underLimit(() => Promise.resolve({ uri: 'x' }), () => 2_000_000, PROGRESS_PHOTO_MAX_BYTES)).rejects.toBeInstanceOf(PhotoTooBigError);
  });
  it('never accepts an empty file', async () => {
    await expect(underLimit(() => Promise.resolve({ uri: 'x' }), () => 0, PROGRESS_PHOTO_MAX_BYTES)).rejects.toBeInstanceOf(PhotoTooBigError);
  });
});

describe('consent gating', () => {
  it('shows the consent step, never the camera, until the client has opted in', () => {
    expect(photosMode({ status: 'ready', consented: false })).toBe('consent');
    expect(canAddPhotos({ status: 'ready', consented: false })).toBe(false);
  });
  it('treats no answer yet as not opted in', () => {
    expect(photosMode({ status: 'loading', consented: null })).toBe('loading');
    expect(photosMode({ status: 'offline', consented: null })).toBe('error');
    expect(photosMode({ status: 'error', consented: null })).toBe('error');
    for (const status of ['loading', 'offline', 'error'] as const) expect(canAddPhotos({ status, consented: null })).toBe(false);
  });
  it('allows photos once opted in', () => {
    expect(photosMode({ status: 'ready', consented: true })).toBe('photos');
    expect(canAddPhotos({ status: 'ready', consented: true })).toBe(true);
  });
});

describe('opt-out always reachable', () => {
  it('offers Turn off when opted in, when it reads as not opted in (a paused client reads nothing) and when the read failed', () => {
    expect(canTurnOff({ status: 'ready', consented: true })).toBe(true);
    expect(canTurnOff({ status: 'ready', consented: false })).toBe(true);
    expect(canTurnOff({ status: 'offline', consented: null })).toBe(true);
    expect(canTurnOff({ status: 'error', consented: null })).toBe(true);
  });
  it('hides it only while the first read is on its way', () => {
    expect(canTurnOff({ status: 'loading', consented: null })).toBe(false);
  });
});

describe('afterRemoveMessage', () => {
  it('says nothing when the files are gone', () => {
    expect(afterRemoveMessage('photo', true)).toBeNull();
    expect(afterRemoveMessage('all', true)).toBeNull();
  });
  it('says the files will be removed later when Storage could not remove them', () => {
    expect(afterRemoveMessage('photo', false)).toMatch(/^Photo deleted\..*removed next time/);
    expect(afterRemoveMessage('all', false)).toMatch(/^Progress photos are off\..*removed next time/);
  });
});

describe('paths and days', () => {
  it('builds the paths the database expects', () => {
    expect(photoPaths(WS, ME, 'abc', 'jpg')).toEqual({ photo: `${WS}/${ME}/abc.jpg`, thumb: `${WS}/${ME}/abc-thumb.jpg` });
  });
  it('groups by day, newest first, one slot per angle', () => {
    const days = groupByDay([photo('a', '2026-12-01', 'front'), photo('b', '2026-12-10', 'side'), photo('c', '2026-12-01', 'back')]);
    expect(days.map((d) => d.day)).toEqual(['2026-12-10', '2026-12-01']);
    expect(Object.keys(days[1].photos).sort()).toEqual(['back', 'front']);
  });
  it('puts an empty today first so its slots can be filled', () => {
    expect(daysWithToday([photo('a', '2026-12-01', 'front')], '2026-12-14').map((d) => d.day)).toEqual(['2026-12-14', '2026-12-01']);
    expect(daysWithToday([photo('a', '2026-12-14', 'front')], '2026-12-14')).toHaveLength(1);
  });
});

describe('strayFiles', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  const old = new Date(now - STRAY_FILE_AGE_MS - 1000).toISOString();
  const fresh = new Date(now - 60_000).toISOString();
  const folder = `${WS}/${ME}`;
  it('lists old files no photo uses, never a photo’s own files or a fresh upload', () => {
    const kept = photo('keep', '2026-12-01', 'front');
    const files = [
      { name: 'keep.webp', created_at: old },
      { name: 'keep-thumb.webp', created_at: old },
      { name: 'gone.webp', created_at: old },
      { name: 'gone-thumb.webp', created_at: old },
      { name: 'uploading.webp', created_at: fresh },
      { name: 'nodate.webp', created_at: null },
      { name: '.emptyFolderPlaceholder', created_at: old },
    ];
    expect(strayFiles(folder, files, [kept], now)).toEqual([`${folder}/gone.webp`, `${folder}/gone-thumb.webp`]);
  });
});

describe('photoErrorCode (friendly messages)', () => {
  it('maps the paused refusal (PT429)', () => {
    expect(photoErrorCode({ code: 'PT429', message: 'client_paused', hint: null })).toBe('paused');
    expect(photoErrorCode({ message: 'new row violates policy: client_paused', statusCode: '403' })).toBe('paused');
  });
  it('maps the 160-file folder cap from the database and from Storage', () => {
    expect(photoErrorCode({ code: '54000', message: 'Too many photo files. Delete some old photos first.', hint: 'too_many_files' })).toBe('too_many_files');
    expect(photoErrorCode({ statusCode: '400', message: 'Too many photo files. Delete some old photos first.' })).toBe('too_many_files');
  });
  it('maps the other refusals from their hint', () => {
    expect(photoErrorCode({ code: '54000', message: 'x', hint: 'photo_cap' })).toBe('photo_cap');
    expect(photoErrorCode({ code: '23505', message: 'x', hint: 'angle_taken' })).toBe('angle_taken');
    expect(photoErrorCode({ code: '42501', message: 'x', hint: 'no_consent' })).toBe('no_consent');
    expect(photoErrorCode({ code: '22023', message: 'x', hint: 'too_big' })).toBe('too_big');
  });
  it('maps a file over the bucket limit and a photo already gone', () => {
    expect(photoErrorCode({ statusCode: '413', message: 'The object exceeded the maximum allowed size' })).toBe('too_big');
    expect(photoErrorCode(new PhotoTooBigError('too_big'))).toBe('too_big');
    expect(photoErrorCode({ code: '42501', message: 'Photo not found.' })).toBe('not_found');
  });
  it('maps no signal to offline', () => {
    expect(photoErrorCode({ message: 'TypeError: Network request failed', code: '' })).toBe('offline');
    expect(photoErrorCode(new TypeError('Network request failed'))).toBe('offline');
  });
  it('falls back to a plain failure', () => {
    expect(photoErrorCode({ code: 'XX000', message: 'boom' })).toBe('failed');
    expect(photoErrorCode('nope')).toBe('failed');
  });
  it('the folder-cap words say what to do', () => {
    expect(PHOTO_ERROR_COPY.too_many_files).toBe('You’ve reached the limit for photo files. Delete some old photos, or try again in an hour.');
  });
  it('gives the friendly words', () => {
    const e = toPhotoError({ code: 'PT429', message: 'client_paused' });
    expect(e.code).toBe('paused');
    expect(e.message).toBe(PHOTO_ERROR_COPY.paused);
    expect(toPhotoError(e)).toBe(e);
  });
});

describe('showPausedPhotosRow', () => {
  it('shows with consent or with photos', () => {
    expect(showPausedPhotosRow({ consented: true, photos: [] })).toBe(true);
    expect(showPausedPhotosRow({ consented: false, photos: [{}] })).toBe(true);
  });
  it('is hidden with no consent and no photos, or before the read', () => {
    expect(showPausedPhotosRow({ consented: false, photos: [] })).toBe(false);
    expect(showPausedPhotosRow(null)).toBe(false);
  });
});
