// What stays on this phone about recipes: my starred ones, when I last looked at the list (for "Just shared" and the
// bell) and how many my coach shares (for the Coach button without signal). All are per account and forgotten on Sign out by the app prefix. Never throws: a failed read is "nothing".
import AsyncStorage from '@react-native-async-storage/async-storage';

export const recipeFavsKey = (userId: string) => `caltracker.recipeFavs.${userId}`;
export const recipesSeenKey = (userId: string) => `caltracker.recipesSeen.${userId}`;

export const recipeCountKey = (userId: string, workspaceId: string) => `caltracker.recipeCount.${userId}.${workspaceId}`;

/** The last known number of coach recipes, or null when there is none. */
export async function readRecipeCount(userId: string, workspaceId: string): Promise<number | null> {
  try {
    const v = await AsyncStorage.getItem(recipeCountKey(userId, workspaceId));
    const n = v === null ? NaN : Number(v);
    return Number.isInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

export async function writeRecipeCount(userId: string, workspaceId: string, count: number): Promise<void> {
  try {
    await AsyncStorage.setItem(recipeCountKey(userId, workspaceId), String(count));
  } catch {
    // read again next time
  }
}

/** The ids in a saved favourites value (anything unreadable is an empty list). */
export function parseFavs(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const v: unknown = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export async function readFavs(userId: string): Promise<Set<string>> {
  try {
    return parseFavs(await AsyncStorage.getItem(recipeFavsKey(userId)));
  } catch {
    return new Set();
  }
}

export async function writeFavs(userId: string, favs: ReadonlySet<string>): Promise<void> {
  try {
    await AsyncStorage.setItem(recipeFavsKey(userId), JSON.stringify([...favs]));
  } catch {
    // a star that is not saved is only forgotten on the next launch
  }
}

/** When I last opened the recipes list (an ISO time), or null if I never did. */
export async function readSeenAt(userId: string): Promise<string | null> {
  try {
    const v = await AsyncStorage.getItem(recipesSeenKey(userId));
    return v && !Number.isNaN(Date.parse(v)) ? v : null;
  } catch {
    return null;
  }
}

export async function writeSeenAt(userId: string, at: string): Promise<void> {
  try {
    await AsyncStorage.setItem(recipesSeenKey(userId), at);
  } catch {
    // shown as new once more
  }
}
