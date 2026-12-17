// What stays on this phone about recipes: my starred ones and when I last looked at the list (for "Just shared" and the
// bell). Both are per account and forgotten on Sign out by the app prefix. Never throws: a failed read is "nothing".
import AsyncStorage from '@react-native-async-storage/async-storage';

export const recipeFavsKey = (userId: string) => `caltracker.recipeFavs.${userId}`;
export const recipesSeenKey = (userId: string) => `caltracker.recipesSeen.${userId}`;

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
