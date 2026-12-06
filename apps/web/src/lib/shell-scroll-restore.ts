// Back and Forward to a coach shell page (app/(coach-shell)) land where the coach was. The browser puts the scroll
// back the moment the address changes, but a shell page is still its short placeholder then (its data is read in the
// browser), so the browser can only scroll as far as the placeholder goes: Back from a client to Home landed near the
// top. This remembers each history entry's scroll and, after Back/Forward, scrolls there again once the page is tall
// enough (within a few seconds, and never against the coach's own scrolling). Browser only.

const KEY = 'ct-shell-scroll:';
const WAIT_MS = 4000;

let installed = false;
let restoring = false;

/** This history entry's key: history-layers' sequence number (every entry the app writes has one), else the address. */
function entryKey(): string {
  const seq = (window.history.state as { ctSeq?: unknown } | null)?.ctSeq;
  return `${KEY}${typeof seq === 'number' ? `#${seq}` : window.location.href}`;
}

function read(key: string): number | null {
  try {
    const v = Number(window.sessionStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function write(key: string, y: number): void {
  try {
    window.sessionStorage.setItem(key, String(Math.round(y)));
  } catch {
    // Storage blocked: Back lands where the browser can put it.
  }
}

/** Scrolls to `y` once the page is tall enough; gives up after WAIT_MS or as soon as the coach scrolls themselves. */
export function restoreTo(y: number, wait = WAIT_MS): void {
  restoring = true;
  const until = Date.now() + wait;
  const stop = () => {
    restoring = false;
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) window.removeEventListener(e, stop);
  };
  for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) window.addEventListener(e, stop, { passive: true });
  const step = () => {
    if (!restoring) return;
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room >= y - 1) {
      window.scrollTo(0, y);
      stop();
      return;
    }
    if (Date.now() > until) {
      stop();
      return;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Once per tab: keep each entry's scroll, and after Back/Forward go back to it. */
export function installShellScrollRestore(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  let frame = 0;
  window.addEventListener(
    'scroll',
    () => {
      if (restoring || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        write(entryKey(), window.scrollY);
      });
    },
    { passive: true },
  );
  window.addEventListener('popstate', () => {
    // Read before the browser's own (clamped) restore fires a scroll event for this entry.
    const y = read(entryKey());
    if (y !== null) restoreTo(y);
  });
}
