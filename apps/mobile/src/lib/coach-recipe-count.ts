// The number of coach recipes for the Coach screen's button: the last known one first, then the server's.
import { readRecipeCount, writeRecipeCount } from './recipe-local';
import { fetchCoachRecipeCount } from './recipes-api';

/** Never throws: without signal the last known number stays. */
export async function loadCoachRecipeCount(userId: string, workspaceId: string, show: (count: number) => void): Promise<void> {
  const kept = await readRecipeCount(userId, workspaceId);
  if (kept !== null) show(kept);
  try {
    const count = await fetchCoachRecipeCount(workspaceId);
    show(count);
    await writeRecipeCount(userId, workspaceId, count);
  } catch {
    // offline
  }
}
