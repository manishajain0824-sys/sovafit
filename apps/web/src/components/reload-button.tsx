'use client';

import { draftsKept, reloadKeepingDrafts } from '@/lib/page-draft';

/**
 * Reloads the page, so it picks up the server actions of a deploy that happened while it was open. When the page keeps
 * its unsaved changes as a draft (usePageDraft) they come back after the reload, so it doesn't ask "Leave page?";
 * anywhere else (or with `askFirst`: a part of the page that keeps no draft itself) the browser still asks first.
 */
export function ReloadButton({ className, askFirst = false }: { className?: string | undefined; askFirst?: boolean }) {
  return (
    <button type="button" className={className} onClick={() => (!askFirst && draftsKept() ? reloadKeepingDrafts() : window.location.reload())}>
      Reload
    </button>
  );
}
