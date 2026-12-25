// A coach's own pictures of built-in exercises, for the phone. The cache keeps only storage PATHS (never signed
// links, which expire after an hour); links are made when needed, in one batch, and reused until shortly before
// they run out. One cache per signed-in user and workspace (a client of two coaches sees each coach's own pictures).
// Every failure ends in "no coach pictures", so the screen shows the library picture. Storage, the server read and
// the signer are injected, so tests need none of them.
import { overridePictures, type OverridePicture, type OverridePictureColumns } from '@caltracker/shared';
import type { KeyValueStorage } from './log-store';

/** One of the coach's pictures, ready to show: the full picture and its small thumbnail (signed links). */
export type CoachPictureUrls = {
  url: string;
  thumbUrl: string;
  /** The storage paths: stable for a picture (a new picture gets a new path), so they make the image cache key, and a renewed link does not reload the picture. */
  path: string;
  thumbPath: string;
};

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
  peek(ids: readonly string[] | null): Record<string, CoachPictureUrls[]>;
  /** Milliseconds until the first of these exercises' links should be renewed (0: now); null when none is signed. */
  renewInMs(ids: readonly string[] | null): number | null;
  /**
   * The coach's pictures for these exercises (null: every exercise of the workspace that has some). Reads the server;
   * if that fails, uses the paths saved last time, and a failure to sign keeps the links still good. Exercises without
   * pictures are left out. With thumbsOnly (a long list) only thumbnails are signed and `url` repeats the thumbnail link.
   * Never throws.
   */
  load(ids: readonly string[] | null, opts?: { thumbsOnly?: boolean }): Promise<Record<string, CoachPictureUrls[]>>;
};

export function createCoachPictures(deps: {
  storage: KeyValueStorage;
  userId: string;
  workspaceId: string;
  /** Rows of exercise_overrides in this workspace that have pictures (only these exercises when ids is given). */
  fetchRows: (ids: readonly string[] | null) => Promise<CoachPictureRow[]>;
  /** One signed link per path, in one request. A path missing from the answer has no link. */
  signPaths: (paths: string[]) => Promise<Map<string, string>>;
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

  const signedFor = (ps: readonly OverridePicture[], thumbsOnly: boolean): CoachPictureUrls[] =>
    ps.flatMap((p) => {
      const thumbUrl = linkOf(p.thumbPath);
      const url = thumbsOnly ? thumbUrl : linkOf(p.path);
      return url && thumbUrl ? [{ url, thumbUrl, path: p.path, thumbPath: p.thumbPath }] : [];
    });

  function view(ids: readonly string[] | null, thumbsOnly = false): Record<string, CoachPictureUrls[]> {
    const out: Record<string, CoachPictureUrls[]> = {};
    for (const id of ids ?? Object.keys(paths)) {
      const signed = signedFor(paths[id] ?? [], thumbsOnly);
      if (signed.length > 0) out[id] = signed;
    }
    return out;
  }

  const filesOf = (ids: readonly string[] | null, thumbsOnly: boolean) =>
    (ids ?? Object.keys(paths)).flatMap((id) => (paths[id] ?? []).flatMap((p) => (thumbsOnly ? [p.thumbPath] : [p.path, p.thumbPath])));

  async function sign(ids: readonly string[] | null, thumbsOnly: boolean): Promise<void> {
    const need = filesOf(ids, thumbsOnly).filter((f) => !linkOf(f, REFRESH_MARGIN_MS));
    if (need.length === 0) return;
    const signed = await signPaths([...new Set(need)]);
    for (const [path, url] of signed) links.set(path, { url, expiresAt: now() + COACH_PICTURE_LINK_SECONDS * 1000 });
  }

  return {
    peek: (ids) => view(ids),
    renewInMs(ids) {
      const soon = filesOf(ids, false).flatMap((f) => {
        const l = links.get(f);
        return l ? [l.expiresAt - REFRESH_MARGIN_MS - now()] : [];
      });
      return soon.length === 0 ? null : Math.max(0, Math.min(...soon));
    },
    async load(ids, opts) {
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
          writes = writes.then(() => storage.setItem(key, snapshot)).catch(() => undefined);
        }
        await sign(ids, thumbsOnly);
        return view(ids, thumbsOnly);
      } catch {
        return view(ids, thumbsOnly); // keep the last answer: links still good, else the library's pictures
      }
    },
  };
}
