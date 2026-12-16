'use client';

import { useEffect, useState } from 'react';
import { thumbPathOf } from '@caltracker/shared';
import { initials } from '../clients/avatar';
import { useBrowserSupabase } from './use-realtime';
import styles from './messages.module.css';

/** The group's icon (its thumbnail, signed for 10 minutes) or, with none or while loading, the name's initials. Decorative: the name is always beside it. */
export function GroupIcon({ name, iconPath, className }: { name: string; iconPath: string | null; className?: string }) {
  const supabase = useBrowserSupabase();
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!iconPath) return;
    let cancelled = false;
    void supabase.storage
      .from('group-chat-icons')
      .createSignedUrl(thumbPathOf(iconPath), 600)
      .then(({ data }) => {
        if (!cancelled && data?.signedUrl) setShown({ path: iconPath, url: data.signedUrl });
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, iconPath]);
  const url = iconPath && shown?.path === iconPath ? shown.url : null;
  return (
    <span aria-hidden="true" className={`${styles.avatar} ${className ?? ''}`}>
      {url ? (
        <img src={url} alt="" className={styles.avatarImage} />
      ) : (
        initials(name)
      )}
    </span>
  );
}
