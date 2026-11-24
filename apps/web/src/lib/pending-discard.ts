'use client';

import { useSyncExternalStore } from 'react';

/**
 * "Form discarded · Undo" (Luca's feedback). A discarded draft is only deleted once its 5-second toast is done, so Undo
 * never has to rebuild anything: it just cancels the wait. One at a time; the store lives in the page (it survives
 * moving between coach pages, not a reload — then the draft is simply kept, the safe side).
 */
export type PendingDiscard<R = unknown> = {
  /** The form being discarded (lists hide it while it waits). */
  id: string;
  /** Where Undo goes back to (the fill-in screen). */
  href: string;
  /** The real delete, run once the toast is done. */
  commit: () => Promise<R>;
};

let current: PendingDiscard | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Start waiting to discard. A discard already waiting is finished first. */
export function discardLater(item: PendingDiscard): void {
  if (current) void commitDiscard();
  current = item;
  emit();
}

/** Undo: keep the form. With an id, only when that form is the one waiting. Returns what was waiting. */
export function undoDiscard(id?: string): PendingDiscard | null {
  if (!current || (id !== undefined && current.id !== id)) return null;
  const was = current;
  current = null;
  emit();
  return was;
}

/** The toast is done (or the page is going away): delete now. Runs once; null when nothing was waiting. */
export async function commitDiscard(): Promise<unknown> {
  if (!current) return null;
  const { commit } = current;
  current = null;
  emit();
  return commit();
}

export const pendingDiscard = (): PendingDiscard | null => current;

export function subscribeDiscard(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The id of the form waiting to be discarded, for lists to leave it out. */
export function usePendingDiscardId(): string | null {
  return useSyncExternalStore(
    subscribeDiscard,
    () => current?.id ?? null,
    () => null,
  );
}
