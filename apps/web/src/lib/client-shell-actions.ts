// Saves on the client page's shell (app/(coach-shell)/client-shell) land the way they did on a server page.
//
// A server action that revalidated used to bring the page's fresh data in its own response, so when the action's
// promise resolved (the "Moved …" toast, the next tap) the page already showed the new data. On the shell the data is
// read in the browser instead; read after the action had resolved, it landed a moment later, under whatever the coach
// did next: a card moved after its menu opened, an older read put back a workout just deleted, and an Undo then acted
// on it. So the shell holds a revalidating action's answer back until it has re-read its data (`sync`), then hands it
// to Next.js: the action resolves with the fresh data already on screen. Browser only; capped so a slow read never
// holds a save for long.

type Sync = () => Promise<void>;

/** Longest a save's answer waits for the re-read. */
export const SYNC_CAP_MS = 4000;

let sync: Sync | null = null;
/** When the last save's re-read finished (0: none waiting to be matched with Next.js's re-render). */
let syncedAt = 0;
/** Next.js re-renders the page as it takes the answer, so this one is matched only if it comes soon after. */
const MATCH_MS = 3000;
let installed = false;

/** Whether this request is a Next.js server action (POST with a Next-Action header). */
export function isServerAction(input: RequestInfo | URL, init?: RequestInit): boolean {
  const h = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  if (!h) return false;
  if (h instanceof Headers) return h.has('next-action');
  if (Array.isArray(h)) return h.some(([k]) => k.toLowerCase() === 'next-action');
  return Object.keys(h).some((k) => k.toLowerCase() === 'next-action');
}

/** The answer says the action revalidated (Next.js's x-action-revalidated: 1 or 2; 0 or absent: it didn't). */
export function didRevalidate(res: Response): boolean {
  const v = res.headers.get('x-action-revalidated');
  return v !== null && v !== '0' && v.trim() !== '';
}

/** fetch, holding a revalidating server action's answer until `sync` has run (at most SYNC_CAP_MS). */
export function syncedFetch(base: typeof fetch): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await base(input, init);
    const run = sync;
    if (!run || !res.ok || !isServerAction(input, init) || !didRevalidate(res)) return res;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = await Promise.race([
      run().then(
        () => true,
        () => false,
      ),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), SYNC_CAP_MS);
      }),
    ]);
    clearTimeout(timer);
    if (done) syncedAt = Date.now();
    return res;
  };
}

/** While the shell is on screen: re-read with `fn` before a revalidating save resolves. Returns the undo. */
export function setActionSync(fn: Sync): () => void {
  if (!installed && typeof window !== 'undefined') {
    installed = true;
    window.fetch = syncedFetch(window.fetch.bind(window));
  }
  sync = fn;
  return () => {
    if (sync === fn) sync = null;
  };
}

/**
 * Next.js re-rendered the page after a save this module already re-read for (true, once per such save): the shell
 * needn't read again. False for any other refresh (router.refresh()), which still needs a read.
 */
export function takeSynced(now = Date.now()): boolean {
  const fresh = syncedAt !== 0 && now - syncedAt < MATCH_MS;
  syncedAt = 0;
  return fresh;
}

/** Tests only. */
export function resetActionSyncForTests(): void {
  sync = null;
  syncedAt = 0;
}
