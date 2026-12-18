// The last-look time with a first-open baseline: on a phone that never looked, the shares that already exist count as
// seen, so nothing shows as a false "new" (the bell, the Recipes row, "Just shared"). Only shares after that are new.
import { readSeenAt, writeSeenAt } from './recipe-local';
import { fetchShareTimes } from './recipes-api';
import { baselineSeenAt } from './recipes-logic';

export async function readSeenAtWithBaseline(userId: string, workspaceId: string): Promise<string | null> {
  const seen = await readSeenAt(userId);
  if (seen !== null) return seen;
  const base = baselineSeenAt(await fetchShareTimes(userId, workspaceId), null, new Date().toISOString());
  if (base !== null) await writeSeenAt(userId, base);
  return base;
}
