'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import calendar from '@/components/calendar/calendar.module.css';
import { noteKeptDraft, pageDraftKey, prunePageDrafts, readPageDraft, removePageDraft, restorableValue, writePageDraft } from './page-draft';

// The page this document was loaded on. Drafts come back only there and only until the first in-app page change:
// navigation type and load time describe the document, not later routes, so a draft left behind elsewhere (a full
// navigation away, a sheet that doesn't reopen) must not turn up on a later visit. Read from the navigation entry (the
// address the document loaded), not the current address: this module may load later, after in-app page changes.
function documentPath(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const nav = performance.getEntriesByType('navigation')[0];
    if (nav?.name) return new URL(nav.name).pathname;
  } catch {
    // No navigation entry: fall back to the address now.
  }
  return window.location.pathname;
}
const loadPath = documentPath();
let movedOn = false;

/** The signed-in coach, whose drafts these are (the coach layout provides it; without it nothing is kept). */
const DraftOwnerContext = createContext<string | null>(null);

/** The signed-in coach's id (null outside the coach pages). */
export const useDraftOwner = () => useContext(DraftOwnerContext);

export function DraftOwner({ userId, children }: { userId: string; children: ReactNode }) {
  // Another coach's, broken or old drafts in this tab go once per load.
  useEffect(() => prunePageDrafts(userId), [userId]);
  const pathname = usePathname();
  useEffect(() => {
    if (pathname !== loadPath) movedOn = true;
  }, [pathname]);
  return <DraftOwnerContext.Provider value={userId}>{children}</DraftOwnerContext.Provider>;
}

export type PageDraftOptions<T> = {
  /** What on the page this is ("workout", "assign-program"); the page's address is added to it. */
  scope: string;
  /** The saved copy the edits grew from (fingerprint() of it, or its saved-at time). */
  base: string;
  /** The unsaved state to keep. Plain data (it is stored as JSON). */
  value: T;
  /** Kept only while true; false (saved, or back to the saved copy) removes it. */
  dirty: boolean;
  /** Checks a stored value before it is used (null: unusable, dropped). */
  parse: (raw: unknown) => T | null;
  /**
   * Puts the kept value back (once, right after the page loads). Leave out to apply `kept` in the page's own effect
   * instead (when putting it back touches refs).
   */
  onRestore?: (value: T) => void;
  /** Turns it off (nothing kept, nothing restored). */
  enabled?: boolean;
};

export type PageDraft<T = unknown> = {
  /** The value that came back on this load (null: none). */
  kept: T | null;
  /** True after unsaved changes came back on this load, until the note is closed. */
  restored: boolean;
  /** Closes the "Restored" note. */
  dismiss: () => void;
};

function navigationType(): string | undefined {
  try {
    return (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
  } catch {
    return undefined;
  }
}

/**
 * Keeps a page's unsaved changes in this tab while they are unsaved, and brings them back after a reload (a deploy's
 * automatic one included, see reloadAfterDeploy). See page-draft.ts for when a draft is used or dropped.
 */
export function usePageDraft<T>({ scope, base, value, dirty, parse, onRestore, enabled = true }: PageDraftOptions<T>): PageDraft<T> {
  const userId = useContext(DraftOwnerContext);
  const pathname = usePathname();
  const key = enabled && userId ? pageDraftKey(userId, pathname, scope) : null;
  const [restored, setRestored] = useState(false);
  const [kept, setKept] = useState<T | null>(null);
  const ready = useRef(false);
  const restoreRef = useRef({ parse, onRestore, base });
  useEffect(() => {
    restoreRef.current = { parse, onRestore, base };
  });

  // On mount: put back a draft kept before this reload, or drop it.
  useEffect(() => {
    if (!key || !userId) return;
    const { parse: check, onRestore: put, base: b } = restoreRef.current;
    const raw = readPageDraft(key);
    if (raw !== null && (movedOn || pathname !== loadPath)) removePageDraft(key);
    else if (raw !== null) {
      const kept = restorableValue(raw, { userId, base: b, now: Date.now(), loadedAt: performance.timeOrigin, navType: navigationType() });
      const parsed = kept === null ? null : check(kept);
      if (parsed === null) removePageDraft(key);
      else {
        put?.(parsed);
        setKept(parsed);
        setRestored(true);
      }
    }
    ready.current = true;
    return () => {
      ready.current = false;
    };
    // Only the first mount of a key decides (pathname is part of the key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, userId]);

  // While unsaved: keep the latest copy. Saved (or back to the saved copy): remove it.
  useEffect(() => {
    if (!key || !userId || !ready.current) return;
    if (dirty) writePageDraft(key, { userId, savedAt: Date.now(), base, value });
    else removePageDraft(key);
  }, [key, userId, base, value, dirty]);

  // Counted while kept, so the Reload button can skip "Leave page?" (the changes come back after it).
  const keeping = Boolean(key && userId && dirty);
  useEffect(() => {
    if (!keeping) return;
    noteKeptDraft(1);
    return () => noteKeptDraft(-1);
  }, [keeping]);

  // Leaving within the app (Discard, a closed sheet): nothing to bring back. A reload or closed tab doesn't run this.
  useEffect(() => {
    if (!key) return;
    return () => removePageDraft(key);
  }, [key]);

  const dismiss = useCallback(() => setRestored(false), []);
  return { kept, restored, dismiss };
}

/**
 * "Restored your unsaved changes." after a reload brought a draft back, with Discard (back to the saved copy) when
 * given. A toast at the bottom of the page, or `inline` inside a dialog (a toast would sit under it).
 */
export function RestoredNote({ draft, onDiscard, inline = false }: { draft: Pick<PageDraft, 'restored' | 'dismiss'>; onDiscard?: () => void; inline?: boolean }) {
  const { restored, dismiss } = draft;
  useEffect(() => {
    if (!restored || inline) return;
    const timer = setTimeout(dismiss, 10_000);
    return () => clearTimeout(timer);
  }, [restored, inline, dismiss]);
  if (!restored) return null;
  const body = (
    <>
      <span data-ph-safe="">Restored your unsaved changes.</span>
      {onDiscard ? (
        <button
          type="button"
          className={calendar.smallButton}
          onClick={() => {
            onDiscard();
            dismiss();
          }}
          data-ph-capture-attribute-label="draft_discard"
          data-ph-safe=""
        >
          Discard
        </button>
      ) : null}
      {inline ? null : (
        <button type="button" className={calendar.smallButton} onClick={dismiss} data-ph-safe="">
          Dismiss
        </button>
      )}
    </>
  );
  if (inline) {
    return (
      <p role="status" className={calendar.preview} data-testid="draft-restored">
        {body}
      </p>
    );
  }
  return (
    <div className={calendar.toastRegion} data-above-action-bar="" role="status" data-testid="draft-restored">
      <div className={calendar.toast}>{body}</div>
    </div>
  );
}
