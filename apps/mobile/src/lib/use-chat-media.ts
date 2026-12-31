// The photos of one chat, newest first, a page at a time, and how many there are (Chat info's Media card and the
// Media screen). Deleted messages and expired group photos are never listed (chat-search-api, mediaPhotos).
import { useCallback, useEffect, useRef, useState } from 'react';
import { mediaPhotos, type MediaPhoto } from '@caltracker/shared';
import { chatMediaCount, loadChatMedia, type ChatRef } from './chat-search-api';

export function useChatMedia(chat: ChatRef | null, { count: withCount = false }: { count?: boolean } = {}) {
  const [photos, setPhotos] = useState<MediaPhoto[]>([]);
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [count, setCount] = useState<{ count: number; more: boolean } | null>(null);
  const run = useRef(0);
  const oldest = useRef<string | null>(null);
  const kind = chat?.kind ?? null;
  // No id yet (the coach chat is still being found): nothing is asked, and the screen keeps waiting.
  const id = chat?.id || null;

  const reload = useCallback(() => {
    if (kind === null || id === null) return;
    const mine = ++run.current;
    const ref = { kind, id };
    loadChatMedia(ref, null).then(
      (page) => {
        if (mine !== run.current) return;
        const list = mediaPhotos(page.rows);
        oldest.current = page.rows[page.rows.length - 1]?.created_at ?? null;
        setPhotos(list);
        setMore(page.more);
        setStatus('ready');
      },
      () => mine === run.current && setStatus((s) => (s === 'ready' ? s : 'failed')),
    );
    if (withCount) chatMediaCount(ref).then((c) => mine === run.current && setCount(c), () => undefined);
  }, [kind, id, withCount]);

  useEffect(reload, [reload]);

  const loading = useRef(false);
  const loadMore = useCallback(async () => {
    if (kind === null || id === null || !more || loading.current || oldest.current === null) return;
    const mine = run.current;
    loading.current = true;
    try {
      const page = await loadChatMedia({ kind, id }, oldest.current);
      if (mine !== run.current) return;
      oldest.current = page.rows[page.rows.length - 1]?.created_at ?? oldest.current;
      // The page starts at the oldest held (inclusive): repeats are dropped by key.
      setPhotos((prev) => [...prev, ...mediaPhotos(page.rows).filter((p) => !prev.some((q) => q.key === p.key))]);
      setMore(page.more);
    } catch {
      // Kept as it is; scrolling to the end asks again.
    } finally {
      loading.current = false;
    }
  }, [kind, id, more]);

  return { photos, more, status, count, reload, loadMore };
}
