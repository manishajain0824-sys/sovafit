// The client's own switch for Sova, their coach's AI assistant: read, saved, and asked about once on Today. The rules
// are in assistant-choice-logic.ts. Saved in the account for the coach's workspace (set_my_assistant_choice).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useState } from 'react';
import { choiceIn, noticeDue, parseReach, reachFresh, switchShown, type AssistantChoice } from './assistant-choice-logic';
import { useSession } from './session';
import { supabase } from './supabase';
import { useFocusEffect } from './use-focus-effect';

export const assistantReachKey = (userId: string) => `caltracker.assistantReach.${userId}`;
/** Holds the workspace the notice was shown for: a new coach with Sova means a new notice. */
export const assistantNoticeKey = (userId: string) => `caltracker.assistantNotice.${userId}`;

async function fetchChoice(workspaceId: string): Promise<AssistantChoice | null> {
  const { data, error } = await supabase.rpc('my_assistant_choices');
  if (error) throw new Error(`my_assistant_choices: ${error.message}`);
  return choiceIn(data, workspaceId);
}

async function saveChoice(workspaceId: string, allowed: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_my_assistant_choice', { p_workspace: workspaceId, p_allowed: allowed });
  if (error) throw new Error(`set_my_assistant_choice: ${error.message}`);
}

/** After a failed check, when it may be asked again (this run of the app only). */
let retryAt = 0;
const RETRY_MS = 5 * 60 * 1000;

/** Is Sova on for my coach? At most one request an hour; the last answer when it can't be asked, null when never known. */
async function fetchReach(userId: string, workspaceId: string): Promise<boolean | null> {
  const last = parseReach(await AsyncStorage.getItem(assistantReachKey(userId)).catch(() => null), workspaceId);
  const now = Date.now();
  if (reachFresh(last, now) || now < retryAt) return last?.on ?? null;
  const answer: { data: { on?: unknown } | null; error: unknown } = await supabase.functions.invoke<{ on?: unknown }>('assistant-proxy?for=client', { method: 'GET' });
  const on = answer.error ? null : answer.data?.on;
  if (typeof on !== 'boolean') {
    retryAt = now + RETRY_MS;
    return last?.on ?? null;
  }
  await AsyncStorage.setItem(assistantReachKey(userId), JSON.stringify({ workspaceId, on, at: now })).catch(() => undefined);
  return on;
}

/** Profile's switch: null while unknown, or when there is nothing to choose (the coach has no Sova). */
export function useAssistantChoice(): { choice: AssistantChoice | null; set: (allowed: boolean) => Promise<void> } {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [choice, setChoice] = useState<AssistantChoice | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !workspaceId) return;
      let alive = true;
      void (async () => {
        const read = await fetchChoice(workspaceId);
        const shown = switchShown(read, null) || switchShown(read, await fetchReach(userId, workspaceId));
        if (alive) setChoice(shown ? read : null);
      })().catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [userId, workspaceId]),
  );
  const set = useCallback(
    async (allowed: boolean) => {
      if (!workspaceId) return;
      await saveChoice(workspaceId, allowed);
      setChoice({ workspaceId, allowed, decided: true });
    },
    [workspaceId],
  );
  return { choice: choice?.workspaceId === workspaceId ? choice : null, set };
}

/** Today's one-time notice: whether it is due, the answer (throws when it can't be saved), and "seen" without one. */
export function useAssistantNotice(): { due: boolean; answer: (allowed: boolean) => Promise<void>; dismiss: () => void } {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [dueFor, setDueFor] = useState<string | null>(null);
  const markSeen = useCallback(() => {
    if (userId && workspaceId) void AsyncStorage.setItem(assistantNoticeKey(userId), workspaceId).catch(() => undefined);
  }, [userId, workspaceId]);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !workspaceId) return;
      let alive = true;
      void (async () => {
        if ((await AsyncStorage.getItem(assistantNoticeKey(userId))) === workspaceId) return;
        const reach = await fetchReach(userId, workspaceId);
        if (reach !== true) return;
        const choice = await fetchChoice(workspaceId);
        // Answered already (another phone): nothing to ask here again.
        if (choice?.decided) markSeen();
        if (alive) setDueFor(noticeDue(choice, reach, false) ? workspaceId : null);
      })().catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [userId, workspaceId, markSeen]),
  );
  const dismiss = useCallback(() => {
    markSeen();
    setDueFor(null);
  }, [markSeen]);
  const answer = useCallback(
    async (allowed: boolean) => {
      if (!workspaceId) return;
      await saveChoice(workspaceId, allowed);
      dismiss();
    },
    [workspaceId, dismiss],
  );
  return { due: dueFor !== null && dueFor === workspaceId, answer, dismiss };
}
