import type { RefFood } from '@caltracker/shared';

/** The search call accepts 1 to 100 characters; a longer name is searched by its first 100 and still matched by the full name. */
export const lookupQuery = (name: string): string => name.slice(0, 100);
export const pickExact = (rows: readonly RefFood[], name: string): RefFood | null => rows.find((r) => r.snapshot.name === name) ?? null;
