import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'caltracker.packetServings.v1';

/** Reads the saved map (food version id → grams) defensively: anything odd is dropped. */
export function parsePacketMap(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, number> = {};
    for (const [k, g] of Object.entries(v)) if (typeof g === 'number' && g > 0 && g <= 5000) out[k] = g;
    return out;
  } catch {
    return {};
  }
}

/** The packet weight this phone saved for a food (null = none). Kept on the phone only; no server change. */
export async function readPacketGrams(versionId: string): Promise<number | null> {
  try {
    return parsePacketMap(await AsyncStorage.getItem(KEY))[versionId] ?? null;
  } catch {
    return null;
  }
}

export async function savePacketGrams(versionId: string, grams: number): Promise<void> {
  try {
    const map = parsePacketMap(await AsyncStorage.getItem(KEY));
    map[versionId] = grams;
    await AsyncStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // Not saving is harmless: the serving still works for this screen.
  }
}
