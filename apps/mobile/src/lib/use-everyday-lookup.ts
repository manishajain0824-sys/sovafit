// Looks up the reference foods behind everyday rows by their exact name (foods.name), through the existing search_ref_foods call.
// Answers are kept for the session; a name that cannot be found is remembered as missing (its row is simply not shown).
import { useEffect, useState } from 'react';
import type { RefFood } from '@caltracker/shared';
import { searchRefFoods } from './food-items-api';

/** The search call accepts 1 to 100 characters; a longer name is searched by its first 100 and still matched by the full name. */
export const lookupQuery = (name: string): string => name.slice(0, 100);
export const pickExact = (rows: readonly RefFood[], name: string): RefFood | null => rows.find((r) => r.snapshot.name === name) ?? null;

const found = new Map<string, RefFood | null>();
const pending = new Map<string, Promise<void>>();

function load(name: string): Promise<void> {
  const open = pending.get(name);
  if (open) return open;
  const p = searchRefFoods(lookupQuery(name), null)
    .then((rows) => void found.set(name, pickExact(rows, name)))
    .catch(() => undefined) // not remembered: tried again on the next search
    .finally(() => pending.delete(name));
  pending.set(name, p);
  return p;
}

/** Foods for the given source names as far as they are known (name -> food); fills in as the lookups return. */
export function useEverydayLookup(names: readonly string[]): Record<string, RefFood | undefined> {
  const key = names.join('\n');
  const [, bump] = useState(0);
  useEffect(() => {
    let alive = true;
    const todo = key === '' ? [] : key.split('\n').filter((n) => !found.has(n));
    if (todo.length === 0) return;
    void Promise.all(todo.map(load)).then(() => alive && bump((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [key]);
  const out: Record<string, RefFood | undefined> = {};
  for (const n of names) out[n] = found.get(n) ?? undefined;
  return out;
}
