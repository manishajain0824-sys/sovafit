// A coach's own pictures of built-in exercises, for the phone. The cache keeps only storage PATHS (never signed
// links, which expire after an hour); links are made when needed, in one batch, and reused until shortly before
// they run out. One cache per signed-in user and workspace (a client of two coaches sees each coach's own pictures).
// Every failure ends in "no coach pictures", so the screen shows the library picture. Storage, the server read and
// the signer are injected, so tests need none of them.
import { overridePictures, type OverridePicture, type OverridePictureColumns } from '@caltracker/shared';
import type { KeyValueStorage } from './log-store';

/** One of the coach's pictures, ready to show: the full picture and its small thumbnail (signed links). */
export type CoachPictureUrls = { url: string; thumbUrl: string };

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
  /**
   * The coach's pictures for these exercises (null: every exercise of the workspace that has some). Reads the server;
   * if that fails, uses the paths saved last time. Exercises without pictures are left out. Never throws.
   */
  load(ids: readonly string[] | null): Promise<Record<string, CoachPictureUrls[]>>;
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
  let storedLoaded: Promise<Paths> | null = null;
  const links = new Map<string, { url: string; expiresAt: number }>();
  let writes: Promise<void> = Promise.resolve();

  const stored = () => (storedLoaded ??= storage.getItem(key).then(parseStoredPaths, (): Paths => ({})));

  function linkOf(path: string): string | undefined {
    const l = links.get(path);
    return l && l.expiresAt - now() > REFRESH_MARGIN_MS ? l.url : undefined;
  }

  const signedFor = (ps: readonly OverridePicture[]): CoachPictureUrls[] =>
    ps.flatMap((p) => {
      const url = linkOf(p.path);
      const thumbUrl = linkOf(p.thumbPath);
      return url && thumbUrl ? [{ url, thumbUrl }] : [];
    });

  function view(ids: readonly string[] | null): Record<string, CoachPictureUrls[]> {
    const out: Record<string, CoachPictureUrls[]> = {};
    for (const id of ids ?? Object.keys(paths)) {
      const signed = signedFor(paths[id] ?? []);
      if (signed.length > 0) out[id] = signed;
    }
    return out;
  }

  async function sign(ids: readonly string[] | null): Promise<void> {
    const need = new Set<string>();
    for (const id of ids ?? Object.keys(paths)) {
      for (const p of paths[id] ?? []) for (const f of [p.path, p.thumbPath]) if (!linkOf(f)) need.add(f);
    }
    if (need.size === 0) return;
    const signed = await signPaths([...need]);
    for (const [path, url] of signed) links.set(path, { url, expiresAt: now() + COACH_PICTURE_LINK_SECONDS * 1000 });
  }

  return {
    peek: view,
    async load(ids) {
      try {
        // What was saved last time fills in for exercises not read yet this session (and keeps them when we save).
        const saved = await stored();
        for (const id of Object.keys(saved)) if (!paths[id]) paths[id] = saved[id]!;
        let rows: CoachPictureRow[] | null = null;
        try {
          rows = await fetchRows(ids);
        } catch {
          rows = null; // offline or refused: the saved paths stand
        }
        if (rows) {
          // The server's answer replaces what we knew for the exercises asked about (a removed picture disappears).
          for (const id of ids ?? Object.keys(paths)) delete paths[id];
          for (const r of rows) {
            const ps = overridePictures(r);
            if (ps.length > 0) paths[r.exercise_id] = ps;
          }
          const snapshot = JSON.stringify(paths);
          writes = writes.then(() => storage.setItem(key, snapshot)).catch(() => undefined);
        }
        await sign(ids);
        return view(ids);
      } catch {
        return {}; // library pictures instead
      }
    },
  };
}
