// Search in one chat while typing: waits a moment after the last letter, shows only the answer for the latest words,
// and reads more a page at a time.
import { useCallback, useEffect, useRef, useState } from 'react';
import { searchTerm } from '@caltracker/shared';
import { searchChat, type ChatRef, type SearchRow } from './chat-search-api';

export const SEARCH_WAIT_MS = 250;

export function useChatSearch(chat: ChatRef | null, waitMs = SEARCH_WAIT_MS) {
  const [query, setQuery] = useState('');
  const term = searchTerm(query);
  const [rows, setRows] = useState<SearchRow[]>([]);
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const run = useRef(0);
  // Goes up to read the same words again (back on the screen): what was deleted or hidden since then leaves.
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound((n) => n + 1), []);
  const kind = chat?.kind ?? null;
  // No id yet (the coach chat is still being found): typed words wait for it.
  const id = chat?.id || null;

  useEffect(() => {
    const mine = ++run.current;
    if (term === null) {
      setRows([]);
      setMore(false);
      setStatus('idle');
      return;
    }
    setStatus('loading');
    if (kind === null || id === null) return;
    const timer = setTimeout(() => {
      searchChat({ kind, id }, term, 0).then(
        (page) => {
          if (mine !== run.current) return;
          setRows(page.rows);
          setMore(page.more);
          setStatus('ready');
        },
        () => mine === run.current && setStatus('failed'),
      );
    }, waitMs);
    return () => clearTimeout(timer);
  }, [kind, id, term, waitMs, round]);

  const held = useRef(rows);
  useEffect(() => {
    held.current = rows;
  });
  const loading = useRef(false);
  const loadMore = useCallback(async () => {
    if (term === null || kind === null || id === null || !more || loading.current) return;
    const mine = run.current;
    loading.current = true;
    try {
      const page = await searchChat({ kind, id }, term, held.current.length);
      if (mine !== run.current) return;
      setRows((prev) => [...prev, ...page.rows.filter((r) => !prev.some((p) => p.id === r.id))]);
      setMore(page.more);
    } catch {
      // The rows held stay; scrolling to the end asks again.
    } finally {
      loading.current = false;
    }
  }, [kind, id, term, more]);

  return { query, setQuery, term, rows, more, status, loadMore, again };
}
