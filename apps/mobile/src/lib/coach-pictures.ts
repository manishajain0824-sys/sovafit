// A coach's own pictures of built-in exercises, for the phone. The cache keeps only storage PATHS (never signed
// links, which expire after an hour); links are made when needed, in one batch, and reused until shortly before
// they run out. One cache per signed-in user and workspace (a client of two coaches sees each coach's own pictures).
// Every failure ends in "no coach pictures", so the screen shows the library picture. Storage, the server read and
// the signer are injected, so tests need none of them.
import { overridePictures, type OverridePicture, type OverridePictureColumns } from '@caltracker/shared';
import type { KeyValueStorage } from './log-store';

/** One of the coach's pictures, ready to show: the full picture and its small thumbnail (signed links). */
/** The small picture: its signed link and its storage path (stable for a picture, so it is the image cache key). */
export type CoachThumb = { thumbUrl: string; thumbPath: string };
/** Both sizes. Only full results carry `url`/`path`, so a thumbnail can never be filed under the full picture's key. */
export type CoachPictureUrls = CoachThumb & { url: string; path: string };
/** What a screen gets: full pictures, or thumbnails only (long lists). */
export type CoachPicture = CoachThumb | CoachPictureUrls;

export type CoachPictureRow = OverridePictureColumns & { exercise_id: string };

export const COACH_PICTURE_LINK_SECONDS = 60 * 60;
/** A link is signed again once less than this is left of it. */
const REFRESH_MARGIN_MS = 10 * 60 * 1000;

/** `caltracker.coachPictures.<userId>.<workspaceId>`: the picture paths last read for this user and workspace. */
export const coachPicturesKey = (userId: string, workspaceId: string) => `caltracker.coachPictures.${userId}.${workspaceId}`;

type Paths = Record<string, OverridePicture[]>;

const isPicture = (p: unknown): p is OverridePicture =>
  typeof p === 'object' && p !== null && typeof (p as OverridePicture).path === 'string' && typeof (p as OverridePicture).thumbPath === 'string';

/** Saved paths back from storage; anything odd is dropped. */
export function parseStoredPaths(raw: string | null): Paths {
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: Paths = {};
    for (const [id, list] of Object.entries(parsed)) {
      if (Array.isArray(list) && list.every(isPicture) && list.length > 0) out[id] = list.map((p) => ({ path: p.path, thumbPath: p.thumbPath }));
    }
    return out;
  } catch {
    return {};
  }
}

export type CoachPictures = {
  /** What is already signed in memory for these exercises (for the first paint). */
  peek(ids: readonly string[] | null, thumbsOnly?: boolean): Record<string, CoachPicture[]>;
  /** Milliseconds until the first of these exercises' links should be renewed (0: now); null when none is signed. */
  renewInMs(ids: readonly string[] | null, thumbsOnly?: boolean): number | null;
  /**
   * The coach's pictures for these exercises (null: every exercise of the workspace that has some). Reads the server;
   * if that fails, uses the paths saved last time, and a failure to sign keeps the links still good. Exercises without
   * pictures are left out. With thumbsOnly (a long list) only thumbnails are signed and returned. Never throws.
   */
  load(ids: readonly string[] | null, opts?: { thumbsOnly?: boolean }): Promise<Record<string, CoachPicture[]>>;
  /** Like load, and says whether the server read and the signing both worked (nothing to show is still ok). */
  loadWithStatus(ids: readonly string[] | null, opts?: { thumbsOnly?: boolean }): Promise<{ pictures: Record<string, CoachPicture[]>; ok: boolean }>;
};

export function createCoachPictures(deps: {
  storage: KeyValueStorage;
  userId: string;
  workspaceId: string;
  /** Rows of exercise_overrides in this workspace that have pictures (only these exercises when ids is given). */
  fetchRows: (ids: readonly string[] | null) => Promise<CoachPictureRow[]>;
  /** One signed link per path, in one request. A path missing from the answer has no link. */
  signPaths: (paths: string[]) => Promise<Map<string, string>>;
  /** False once another account (or nobody) is signed in: nothing is saved then. Defaults to always true. */
  isSignedInAs?: (userId: string) => boolean;
  now?: () => number;
}): CoachPictures {
  const { storage, userId, workspaceId, fetchRows, signPaths } = deps;
  const now = deps.now ?? Date.now;
  const key = coachPicturesKey(userId, workspaceId);
  const paths: Paths = {}; // by exercise id, from the last good read
  let savedMerged = false;
  const links = new Map<string, { url: string; expiresAt: number }>();
  let writes: Promise<void> = Promise.resolve();

  /** A link still good for at least `margin` ms. */
  function linkOf(path: string, margin = 0): string | undefined {
    const l = links.get(path);
    return l && l.expiresAt - now() > margin ? l.url : undefined;
  }

  const signedFor = (ps: readonly OverridePicture[], thumbsOnly: boolean): CoachPicture[] =>
    ps.flatMap((p): CoachPicture[] => {
      const thumbUrl = linkOf(p.thumbPath);
      if (!thumbUrl) return [];
      if (thumbsOnly) return [{ thumbUrl, thumbPath: p.thumbPath }];
      const url = linkOf(p.path);
      return url ? [{ url, thumbUrl, path: p.path, thumbPath: p.thumbPath }] : [];
    });

  function view(ids: readonly string[] | null, thumbsOnly = false): Record<string, CoachPicture[]> {
    const out: Record<string, CoachPicture[]> = {};
    for (const id of ids ?? Object.keys(paths)) {
      const ps = paths[id] ?? [];
      const signed = signedFor(ps, thumbsOnly);
      // All or nothing per exercise: with one picture missing, an end picture must not pose as the start.
      if (signed.length > 0 && signed.length === ps.length) out[id] = signed;
    }
    return out;
  }

  const filesOf = (ids: readonly string[] | null, thumbsOnly: boolean) =>
    (ids ?? Object.keys(paths)).flatMap((id) => (paths[id] ?? []).flatMap((p) => (thumbsOnly ? [p.thumbPath] : [p.path, p.thumbPath])));

  /** True when every file that needed a link got one. */
  async function sign(ids: readonly string[] | null, thumbsOnly: boolean): Promise<boolean> {
    const need = [...new Set(filesOf(ids, thumbsOnly).filter((f) => !linkOf(f, REFRESH_MARGIN_MS)))];
    if (need.length === 0) return true;
    const signed = await signPaths(need);
    for (const [path, url] of signed) links.set(path, { url, expiresAt: now() + COACH_PICTURE_LINK_SECONDS * 1000 });
    return need.every((f) => signed.has(f));
  }

  async function loadWithStatus(ids: readonly string[] | null, opts?: { thumbsOnly?: boolean }) {
    const thumbsOnly = opts?.thumbsOnly ?? false;
    try {
      // What was saved last time fills in once, at the first load; after that the server's word for an exercise
      // asked about always wins (a removed picture must not come back with a later load).
      if (!savedMerged) {
        savedMerged = true;
        const saved = parseStoredPaths(await storage.getItem(key).catch(() => null));
        for (const id of Object.keys(saved)) if (!paths[id]) paths[id] = saved[id]!;
      }
      let rows: CoachPictureRow[] | null = null;
      try {
        rows = await fetchRows(ids);
      } catch {
        rows = null; // offline or refused: the saved paths stand
      }
      if (rows) {
        for (const id of ids ?? Object.keys(paths)) delete paths[id];
        for (const r of rows) {
          const ps = overridePictures(r);
          if (ps.length > 0) paths[r.exercise_id] = ps;
        }
        const snapshot = JSON.stringify(paths);
        // Checked again right before the write: an answer landing after Sign out must not save this person's paths.
        const stillMe = deps.isSignedInAs ?? (() => true);
        writes = writes.then(() => (stillMe(userId) ? storage.setItem(key, snapshot) : undefined)).catch(() => undefined);
      }
      const signedAll = await sign(ids, thumbsOnly);
      return { pictures: view(ids, thumbsOnly), ok: rows !== null && signedAll };
    } catch {
      return { pictures: view(ids, thumbsOnly), ok: false }; // keep the last answer: links still good, else the library's
    }
  }

  return {
    peek: (ids, thumbsOnly = false) => view(ids, thumbsOnly),
    renewInMs(ids, thumbsOnly = false) {
      const soon = filesOf(ids, thumbsOnly).flatMap((f) => {
        const l = links.get(f);
        return l ? [l.expiresAt - REFRESH_MARGIN_MS - now()] : [];
      });
      return soon.length === 0 ? null : Math.max(0, Math.min(...soon));
    },
    loadWithStatus,
    load: async (ids, opts) => (await loadWithStatus(ids, opts)).pictures,
  };
}
