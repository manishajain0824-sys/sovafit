import { useEffect, useState } from 'react';
import { CoachAvatar } from '@/components/coach-avatar';
import { createIconUrlCache } from '@/lib/group-logic';
import { signGroupIcon } from '@/lib/groups-api';

// Links live 10 minutes (GROUP_SIGNED_SECONDS); reuse one for 8.
const cache = createIconUrlCache(8 * 60_000);

/**
 * A group's icon, or the name's initials when it has none or can't load. Decorative (hidden from screen readers): the
 * group's name always sits beside it, and the picture is never described.
 */
export function GroupIcon({ name, iconPath, size = 44, radius, tint }: { name: string; iconPath: string | null; size?: number; radius?: number; tint?: boolean }) {
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!iconPath) return;
    const hit = cache.get(iconPath, Date.now());
    if (hit) {
      setLoaded({ path: iconPath, url: hit });
      return;
    }
    let cancelled = false;
    void signGroupIcon(iconPath).then((url) => {
      if (url) cache.set(iconPath, url, Date.now());
      if (!cancelled) setLoaded({ path: iconPath, url });
    });
    return () => {
      cancelled = true;
    };
  }, [iconPath]);
  const url = iconPath && loaded?.path === iconPath ? loaded.url : null;
  return <CoachAvatar name={name} url={url} size={size} radius={radius} tint={tint} />;
}
