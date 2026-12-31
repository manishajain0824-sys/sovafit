'use client';

import { useCallback, useEffect, useState } from 'react';
import { sovaBuildFlag, sovaStatus, type SovaStatus } from '@/lib/sova/proxy';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { SOVA_OWL_SMALL, SovaPanel } from './sova-panel';
import styles from './sova.module.css';

// Sova's launcher. Nothing at all (not even a request) unless the site was built with NEXT_PUBLIC_SOVA=on, and then
// only when the assistant-proxy's status says Sova is on for this coach and names this coach's own workspace: every
// read and the send are scoped to that workspace.

export function SovaLauncher({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const [status, setStatus] = useState<SovaStatus>({ on: false });
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!sovaBuildFlag()) return;
    let live = true;
    void sovaStatus(createBrowserSupabase(), workspaceId).then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [workspaceId]);

  if (!status.on) return null;
  return (
    <>
      {open ? null : (
        <button type="button" className={styles.launcher} aria-label="Ask Sova" onClick={() => setOpen(true)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture; next/image needs the Next server */}
          <img src={SOVA_OWL_SMALL} alt="" width={44} height={44} />
        </button>
      )}
      <SovaPanel open={open} userId={userId} workspaceId={status.workspaceId} onClose={close} />
    </>
  );
}
