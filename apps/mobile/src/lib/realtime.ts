// The one way the app joins a Supabase Realtime channel (chat, Today's workout logs).
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { supabase } from './supabase';

export type ChangeSpec = {
  table: 'messages' | 'conversation_reads' | 'workout_logs' | 'group_messages' | 'group_message_reactions' | 'message_reactions';
  filter: string;
  /** Which changes to hear; every one ('*') when left out. */
  events?: readonly ('INSERT' | 'UPDATE')[];
};

/**
 * Joins a Realtime channel and returns the function that leaves it. Every call uses its own unique topic: the client
 * is shared, and a channel that is still leaving (a quick remount) would otherwise be handed back by name, the new
 * subscribe would do nothing, and the pending removal would then kill the live updates for good. `onReady` runs on
 * every join, the first and each rejoin after a drop (catch up then). Nothing is called once left.
 */
export function subscribeChanges(
  channelName: string,
  specs: ChangeSpec[],
  handlers: {
    /** `event`: what happened to the row ('INSERT' or 'UPDATE'). */
    onChange: (table: ChangeSpec['table'], row: Record<string, unknown>, event: string) => void;
    onReady?: (() => void) | undefined;
  },
): () => void {
  let active = true;
  let channel = supabase.channel(`${channelName}:${randomUUID()}`);
  for (const spec of specs) {
    for (const event of spec.events ?? (['*'] as const)) {
      channel = channel.on(
        'postgres_changes',
        { event, schema: 'public', table: spec.table, filter: spec.filter },
        (payload) => {
          if (active) handlers.onChange(spec.table, payload.new, payload.eventType);
        },
      );
    }
  }
  void (async () => {
    // Load the client's token into Realtime before joining. Otherwise the first join can go out with only the anon
    // key, Realtime checks every change as anon, RLS hides every row, and nothing arrives even though the channel
    // says it is subscribed. No argument: takes the session's token now and keeps refreshing it afterwards.
    await supabase.realtime.setAuth().catch(() => undefined);
    if (!active) return;
    channel.subscribe((status) => {
      if (active && status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) handlers.onReady?.();
    });
  })();
  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}
