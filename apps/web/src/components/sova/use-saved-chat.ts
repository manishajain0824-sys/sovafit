'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { saveChat, type OpenedChat } from '@/lib/sova/history';
import type { SovaThread } from '@/lib/sova/loop';
import { savedChat, type SavedMessage, type SovaItem } from '@/lib/sova/saved-chat';

// Saves the chat on screen as it goes (plan 3.13), one save after the other. Each chat has its own record here, so a
// late answer about the last chat never touches the next one.

/** Why this chat is no longer saved, or `failed` while the last save did not get through (the next one sends it again). */
export type SaveTrouble = 'gone' | 'client_gone' | 'full' | 'failed' | null;
type Chat = { id: string; isNew: boolean; ids: Map<string, string>; times: Map<string, string>; stored: Map<string, string>; over: Exclude<SaveTrouble, 'failed' | null> | null; queue: Promise<void> };
const startChat = (saved?: OpenedChat): Chat => ({
  id: saved?.id ?? crypto.randomUUID(),
  isNew: !saved,
  ids: new Map(),
  times: new Map(),
  stored: new Map(saved?.messages.map((m) => [m.id, JSON.stringify(m)])),
  over: null,
  queue: Promise.resolve(),
});
const remember = (map: Map<string, string>, key: string, make: () => string) => {
  const had = map.get(key);
  if (had !== undefined) return had;
  const made = make();
  map.set(key, made);
  return made;
};

export function useSavedChat(supabase: SupabaseClient<Database>, workspaceId: string, items: readonly SovaItem[], thread: SovaThread, waiting: boolean) {
  const chat = useRef<Chat | null>(null);
  const [trouble, setTrouble] = useState<SaveTrouble>(null);

  useEffect(() => {
    if (waiting || items.length === 0) return;
    const c = (chat.current ??= startChat());
    const next = savedChat(items, thread, (key) => remember(c.ids, key, () => crypto.randomUUID()), (key) => remember(c.times, key, () => new Date().toISOString()));
    if (!next) return;
    const tell = (t: SaveTrouble) => {
      if (chat.current === c) setTrouble(t);
    };
    c.queue = c.queue.then(async () => {
      const changed = (m: SavedMessage) => c.stored.get(m.id) !== JSON.stringify(m);
      for (;;) {
        if (c.over === 'gone' || c.over === 'client_gone') return;
        // A full chat still takes how its cards ended.
        const messages = next.messages.filter((m) => changed(m) && (c.over !== 'full' || c.stored.has(m.id)));
        if (messages.length === 0) return;
        const result = await saveChat(supabase, workspaceId, c.id, c.isNew, { ...next, messages });
        if (result === 'saved') {
          c.isNew = false;
          for (const m of messages) c.stored.set(m.id, JSON.stringify(m));
          return tell(c.over);
        }
        if (result === 'failed') return tell(c.over ?? 'failed');
        const again = result === 'full' && c.over === null;
        c.over = result;
        tell(result);
        if (!again) return;
      }
    });
  }, [items, thread, waiting, supabase, workspaceId]);

  /** A new chat, or a saved one opened again. */
  const begin = useCallback((saved?: OpenedChat) => {
    chat.current = saved ? startChat(saved) : null;
    setTrouble(null);
  }, []);
  const currentId = useCallback(() => chat.current?.id ?? null, []);
  /** Once every save so far is through: the list then shows this chat as it is. */
  const settled = useCallback(() => chat.current?.queue ?? Promise.resolve(), []);
  return { trouble, begin, currentId, settled };
}
