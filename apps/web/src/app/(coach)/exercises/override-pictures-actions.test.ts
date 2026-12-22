import { beforeEach, describe, expect, it, vi } from 'vitest';

// saveOverridePictures / restoreDefaultPictures (board EX1): the coach's own pictures of a built-in, per workspace.
// Paths are checked on the server, both files must be in storage, old files are deleted, and clearing the video and
// notes never drops a row that still holds pictures.

const WS = '00000000-0000-4000-8000-000000000001';
const EX = '00000000-0000-4000-8000-0000000000e1';
const FOLDER = `${WS}/${EX}`;
const A = { path: `${FOLDER}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`, thumbPath: `${FOLDER}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-thumb.webp` };
const B = { path: `${FOLDER}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg`, thumbPath: `${FOLDER}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb-thumb.jpg` };

type Row = Record<string, string | null>;
let builtin = true;
let row: Row | null = null;
let inStorage: string[] = [];
const ops: { table: string; op: string; value?: unknown; filters: string[] }[] = [];
const removed: string[][] = [];

function table(name: string) {
  const rec: { table: string; op: string; value?: unknown; filters: string[] } = { table: name, op: 'select', filters: [] };
  const result = () => {
    if (name === 'exercises') return { data: builtin ? { id: EX } : null, error: null };
    if (rec.op === 'select') return { data: row, error: null };
    // update / delete / insert answer with the rows they touched
    const matches = (r: Row) =>
      rec.filters.every((f) => {
        const [kind, col] = f.split(' ');
        if (kind === 'not') return r[col!] != null;
        if (kind === 'is') return r[col!] == null;
        // or "a.not.is.null,b.not.is.null": true when any listed column is set
        if (kind === 'or') return col!.split(',').some((c) => r[c.split('.')[0]!] != null);
        return true;
      });
    const touched = rec.op === 'insert' || (row !== null && matches(row));
    if (touched) {
      if (rec.op === 'delete') row = null;
      else row = { ...(row ?? {}), ...(rec.value as Row) };
    }
    return { data: touched ? [{ exercise_id: EX }] : [], error: null };
  };
  const b = {
    select: () => b,
    eq: (col: string) => (rec.filters.push(`eq ${col}`), b),
    not: (col: string) => (rec.filters.push(`not ${col} null`), b),
    is: (col: string) => (rec.filters.push(`is ${col} null`), b),
    or: (expr: string) => (rec.filters.push(`or ${expr}`), b),
    update: (value: unknown) => ((rec.op = 'update'), (rec.value = value), ops.push(rec), b),
    insert: (value: unknown) => ((rec.op = 'insert'), (rec.value = value), ops.push(rec), b),
    delete: () => ((rec.op = 'delete'), ops.push(rec), b),
    maybeSingle: () => Promise.resolve(result()),
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad),
  };
  return b;
}

const storage = {
  from: () => ({
    list: (folder: string, opts: { search?: string }) => {
      const names = inStorage.filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1));
      return Promise.resolve({ data: names.filter((n) => !opts.search || n.includes(opts.search)).map((n) => ({ name: n })), error: null });
    },
    remove: (paths: string[]) => (removed.push(paths), Promise.resolve({ data: [], error: null })),
  }),
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: WS }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ from: table, storage }) }));

import { restoreDefaultPictures, saveOverride, saveOverridePictures } from './actions';

const cols = (s: typeof A | null, e: typeof A | null = null) => ({
  start_photo_path: s?.path ?? null,
  start_thumb_path: s?.thumbPath ?? null,
  end_photo_path: e?.path ?? null,
  end_thumb_path: e?.thumbPath ?? null,
});

beforeEach(() => {
  builtin = true;
  row = null;
  inStorage = [];
  ops.length = 0;
  removed.length = 0;
});

describe('saveOverridePictures', () => {
  it('creates the override with both pictures once all four files are there', async () => {
    inStorage = [A.path, A.thumbPath, B.path, B.thumbPath];
    expect(await saveOverridePictures(EX, [A, B])).toEqual({ ok: true });
    expect(ops).toEqual([expect.objectContaining({ op: 'insert', value: { workspace_id: WS, exercise_id: EX, ...cols(A, B) } })]);
    expect(removed).toEqual([]);
  });

  it('refuses a picture whose thumbnail is missing in storage', async () => {
    inStorage = [A.path];
    expect(await saveOverridePictures(EX, [A])).toMatchObject({ ok: false, code: 'exercise_photo_failed' });
    expect(ops).toEqual([]);
  });

  it('refuses another folder, a wrong thumbnail, or a custom exercise', async () => {
    const other = { path: A.path.replace(WS, '00000000-0000-4000-8000-000000000002'), thumbPath: A.thumbPath.replace(WS, '00000000-0000-4000-8000-000000000002') };
    expect(await saveOverridePictures(EX, [other])).toMatchObject({ ok: false, code: 'request_invalid' });
    expect(await saveOverridePictures(EX, [{ path: A.path, thumbPath: B.thumbPath }])).toMatchObject({ ok: false, code: 'request_invalid' });
    builtin = false;
    inStorage = [A.path, A.thumbPath];
    expect(await saveOverridePictures(EX, [A])).toMatchObject({ ok: false, code: 'exercise_not_found' });
    expect(ops).toEqual([]);
  });

  it('updates an existing override and deletes the replaced files', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: null, ...cols(A) };
    inStorage = [A.path, A.thumbPath, B.path, B.thumbPath];
    expect(await saveOverridePictures(EX, [B])).toEqual({ ok: true });
    expect(ops).toEqual([expect.objectContaining({ op: 'update', value: cols(B) })]);
    expect(removed).toEqual([[A.path, A.thumbPath]]);
    expect(row).toMatchObject({ youtube_url: 'https://youtu.be/x', start_photo_path: B.path });
  });
});

describe('restoreDefaultPictures', () => {
  it('deletes the row and the files when nothing else is on it', async () => {
    row = { youtube_url: null, coach_notes: null, ...cols(A, B) };
    expect(await restoreDefaultPictures(EX)).toEqual({ ok: true });
    expect(ops.map((o) => o.op)).toEqual(['delete']);
    expect(removed).toEqual([[A.path, A.thumbPath, B.path, B.thumbPath]]);
  });

  it('keeps the video and notes', async () => {
    row = { youtube_url: null, coach_notes: 'Knees out', ...cols(A) };
    expect(await restoreDefaultPictures(EX)).toEqual({ ok: true });
    // The delete only goes while there is no video and no notes: here it touches nothing, so the pictures are cleared.
    expect(ops.map((o) => o.op)).toEqual(['delete', 'update']);
    expect(ops[1]).toEqual(expect.objectContaining({ value: cols(null) }));
    expect(row).toMatchObject({ coach_notes: 'Knees out', start_photo_path: null });
  });

  it('does nothing without pictures', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: null, ...cols(null) };
    expect(await restoreDefaultPictures(EX)).toEqual({ ok: true });
    expect(ops).toEqual([]);
    expect(removed).toEqual([]);
  });
});

const MUSCLES = { primary_muscles: 'chest', secondary_muscles: 'triceps' };

describe('the coach\'s own muscles survive picture and video changes (audit coach-web #1)', () => {
  it('"Use default pictures" keeps a row that holds muscles: only the pictures are cleared', async () => {
    row = { youtube_url: null, coach_notes: null, ...MUSCLES, ...cols(A, B) };
    expect(await restoreDefaultPictures(EX)).toEqual({ ok: true });
    expect(ops.map((o) => o.op)).toEqual(['delete', 'update']);
    expect(row).toMatchObject({ ...MUSCLES, start_photo_path: null, end_photo_path: null });
    expect(removed).toEqual([[A.path, A.thumbPath, B.path, B.thumbPath]]);
  });

  it('"Use default pictures" still deletes a row that holds nothing else (no muscles either)', async () => {
    row = { youtube_url: null, coach_notes: null, primary_muscles: null, secondary_muscles: null, ...cols(A, B) };
    expect(await restoreDefaultPictures(EX)).toEqual({ ok: true });
    expect(row).toBeNull();
  });

  it('clearing the video and notes keeps a row that holds muscles but no pictures', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: 'n', ...MUSCLES, ...cols(null) };
    expect(await saveOverride(EX, { youtubeUrl: null, coachNotes: null })).toEqual({ ok: true });
    expect(row).toMatchObject({ youtube_url: null, coach_notes: null, ...MUSCLES });
  });

  it('clearing the video and notes keeps muscles and pictures together', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: 'n', ...MUSCLES, ...cols(A) };
    expect(await saveOverride(EX, { youtubeUrl: null, coachNotes: null })).toEqual({ ok: true });
    expect(row).toMatchObject({ youtube_url: null, coach_notes: null, ...MUSCLES, start_photo_path: A.path });
  });

  it('clearing the video and notes still deletes a row with no pictures and no muscles', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: 'n', primary_muscles: null, secondary_muscles: null, ...cols(null) };
    expect(await saveOverride(EX, { youtubeUrl: null, coachNotes: null })).toEqual({ ok: true });
    expect(row).toBeNull();
  });
});

describe('saveOverride (video and notes)', () => {
  it('clearing both keeps a row that holds pictures', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: 'n', ...cols(A) };
    expect(await saveOverride(EX, { youtubeUrl: null, coachNotes: null })).toEqual({ ok: true });
    expect(ops.map((o) => o.op)).toEqual(['update']);
    expect(row).toMatchObject({ youtube_url: null, coach_notes: null, start_photo_path: A.path });
  });

  it('clearing both deletes a row without pictures', async () => {
    row = { youtube_url: 'https://youtu.be/x', coach_notes: 'n', ...cols(null) };
    expect(await saveOverride(EX, { youtubeUrl: null, coachNotes: null })).toEqual({ ok: true });
    expect(ops.map((o) => o.op)).toEqual(['update', 'delete']);
    expect(row).toBeNull();
  });
});
