// Looks up the reference foods behind everyday rows by their exact name (foods.name), through the existing search_ref_foods call.
// Answers are kept for the session; a name that cannot be found is remembered as missing (its row is simply not shown).
import { useEffect, useState } from 'react';
import type { RefFood } from '@caltracker/shared';
import { lookupQuery, pickExact } from './everyday-lookup-name';
import { searchRefFoods } from './food-items-api';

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
