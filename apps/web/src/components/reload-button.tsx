'use client';

import { reloadKeepingDrafts } from '@/lib/page-draft';

/**
 * Reloads the page, so it picks up the server actions of a deploy that happened while it was open. Pages that keep a
 * draft (usePageDraft) get their unsaved changes back after the reload, so it doesn't ask "Leave page?" first.
 */
export function ReloadButton({ className }: { className?: string | undefined }) {
  return (
    <button type="button" className={className} onClick={() => reloadKeepingDrafts()}>
      Reload
    </button>
  );
}
