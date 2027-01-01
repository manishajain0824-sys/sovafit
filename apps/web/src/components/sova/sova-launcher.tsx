'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { UnitsLike } from '@caltracker/shared';
import { shellRefreshedCoach } from '@/lib/coach-gate/refresh-coach';
import { sovaStatus, type SovaStatus } from '@/lib/sova/proxy';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { SOVA_OWL_SMALL, SovaPanel } from './sova-panel';
import styles from './sova.module.css';

// Sova's launcher. Drawn only when the assistant-proxy's status says Sova is on for this coach and names this coach's
// own workspace: every read and the send are scoped to that workspace. The server's list is the only switch.

export function SovaLauncher({ workspaceId, units }: { workspaceId: string; units: UnitsLike }) {
  const [status, setStatus] = useState<SovaStatus>({ on: false });
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const router = useRouter();
  /** The coach changed their own units in the chat: the page behind it, and Sova's own workout cards, show the new ones. */
  const unitsChanged = () => {
    if (!shellRefreshedCoach()) router.refresh();
  };

  // Wide screens dock the open drawer beside the page (globals.css narrows the body); removed on close and unmount.
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    html.setAttribute('data-sova-dock', '');
    return () => html.removeAttribute('data-sova-dock');
  }, [open]);

  // While on, pages leave room for the floating button (globals.css).
  useEffect(() => {
    if (!status.on) return;
    const html = document.documentElement;
    html.setAttribute('data-sova', '');
    return () => html.removeAttribute('data-sova');
  }, [status.on]);

  useEffect(() => {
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
      <SovaPanel open={open} workspaceId={status.workspaceId} units={units} initialQuota={status.quota ?? null} onClose={close} onUnits={unitsChanged} />
    </>
  );
}
