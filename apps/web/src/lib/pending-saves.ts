import { isServerAction } from './client-shell-actions';

// How many saves (Next.js server actions) this page is waiting for right now, so a reload the page does by itself never
// cuts one off. A page sends its last changes as it closes (the form builder), and by then nothing on screen warns.

/** Quiet for this long counts as sent: a save made while the page closes starts a moment later. */
export const QUIET_MS = 150;
const CHECK_MS = 50;

let inFlight = 0;
let installed = false;

/** fetch, counting the server actions that have no answer yet. */
export function countedFetch(base: typeof fetch): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isServerAction(input, init)) return base(input, init);
    inFlight += 1;
    try {
      return await base(input, init);
    } finally {
      inFlight -= 1;
    }
  };
}

/** Starts counting (once per page load). */
export function watchSaves(): void {
  if (installed) return;
  installed = true;
  window.fetch = countedFetch(window.fetch.bind(window));
}

/** Runs `run` once no save has been waiting for QUIET_MS. Returns the cancel. */
export function whenSavesSent(run: () => void): () => void {
  let quiet = 0;
  const timer = setInterval(() => {
    quiet = inFlight === 0 ? quiet + CHECK_MS : 0;
    if (quiet < QUIET_MS) return;
    clearInterval(timer);
    run();
  }, CHECK_MS);
  return () => clearInterval(timer);
}
