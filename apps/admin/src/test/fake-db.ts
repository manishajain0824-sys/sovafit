import { vi } from 'vitest';

type Reply = { data?: unknown; error?: { message?: string; code?: string } | null };
type Handler = Reply | ((args: Record<string, unknown>) => Reply);

/** A stand-in for the signed-in admin's Supabase client: `rpc(name, args)` answers from `handlers`, and every call is recorded. */
export function fakeDb(handlers: Record<string, Handler> = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const rpc = vi.fn((name: string, args: Record<string, unknown> = {}) => {
    calls.push({ name, args });
    const h = handlers[name];
    const r = typeof h === 'function' ? h(args) : (h ?? { data: null });
    return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
  });
  const invoke = vi.fn((name: string, opts: { body: unknown }) => {
    calls.push({ name: `fn:${name}`, args: opts.body as Record<string, unknown> });
    return Promise.resolve(handlers[`fn:${name}`] ? (handlers[`fn:${name}`] as Reply) : { data: null, error: null });
  });
  return { db: { rpc, functions: { invoke } }, calls, named: (n: string) => calls.filter((c) => c.name === n) };
}

/** What `redirect()` / a refused `requireAdmin` throws in a test, so the action stops where Next would. */
export class Refused extends Error {}
