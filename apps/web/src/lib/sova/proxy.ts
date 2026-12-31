import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssistantReply, Database } from '@caltracker/shared';
import { FunctionsHttpError } from '@supabase/supabase-js';
import type { ProxyAnswer, ProxyCall } from './loop';

// The website's only way to the model: the assistant-proxy Edge Function, called with the coach's own sign-in.

type Db = SupabaseClient<Database>;
const FN = 'assistant-proxy';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Build-time switch: without it the website never even asks the proxy (Sova off: nothing changes for anyone). */
export const sovaBuildFlag = (): boolean => process.env.NEXT_PUBLIC_SOVA === 'on';

export type SovaStatus = { on: true; workspaceId: string } | { on: false };

/** On only when the proxy says so for this coach and names the coach's own current workspace. */
export function readStatus(body: unknown, gateWorkspaceId: string): SovaStatus {
  if (typeof body !== 'object' || body === null) return { on: false };
  const b = body as Record<string, unknown>;
  const on = b.on;
  const workspaceId = b.workspaceId;
  if (on !== true || typeof workspaceId !== 'string' || !UUID.test(workspaceId)) return { on: false };
  if (workspaceId.toLowerCase() !== gateWorkspaceId.toLowerCase()) return { on: false };
  return { on: true, workspaceId: gateWorkspaceId };
}

export async function sovaStatus(supabase: Db, gateWorkspaceId: string): Promise<SovaStatus> {
  try {
    const res = await supabase.functions.invoke<unknown>(FN, { method: 'GET' });
    if (res.error) return { on: false };
    return readStatus(res.data, gateWorkspaceId);
  } catch {
    return { on: false };
  }
}

async function codeOf(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = (await (error.context as Response).json()) as { error?: unknown };
      if (typeof body.error === 'string' && /^[a-z_]{1,40}$/.test(body.error)) return body.error;
    } catch {
      /* not JSON */
    }
  }
  return 'unavailable';
}

export function proxyCaller(supabase: Db): ProxyCall {
  return async (body): Promise<ProxyAnswer> => {
    try {
      const res = await supabase.functions.invoke<AssistantReply>(FN, { method: 'POST', body });
      const data: AssistantReply | null = res.data;
      const error: unknown = res.error;
      if (error || !data || !Array.isArray(data.content)) return { ok: false, code: await codeOf(error) };
      return { ok: true, reply: data };
    } catch {
      return { ok: false, code: 'unavailable' };
    }
  };
}
