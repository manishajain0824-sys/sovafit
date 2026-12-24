import type { LoggedItem } from './recent-foods';

/**
 * Remove on a Food list (MJ, 24 Dec): it hides the row from that list only. Logged days, totals and the food itself are
 * never touched. A marker (hidden_food_items) holds the list, the row's key and when it was hidden; Undo removes it.
 */
export type HiddenKind = 'logged_meal' | 'saved_food' | 'recent_food' | 'past_meal';
export type HiddenItem = { kind: HiddenKind; key: string; hiddenAt: string };

/** A short, stable key for a long one, so a meal's name or foods never leave the phone in a marker (53 bits). */
export function hiddenKey(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `h1:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** The same foods at the same amounts are one meal in Meals you logged, whatever their order. */
export const mealSignature = (items: readonly Pick<LoggedItem, 'foodId' | 'servingLabel' | 'quantity'>[]): string =>
  items.map((i) => `${i.foodId}|${i.servingLabel.trim().toLowerCase()}|${i.quantity}`).sort().join('#');

/** The later of two times (null = none). */
export function laterOf(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a || !b) return a || b || null;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

/**
 * When a row is hidden from: now, or the time the row was last logged when that is later (the phone's clock runs behind
 * the server's), so Remove always takes the row away.
 */
export function hiddenFrom(now: Date, rowAt: string | null): string {
  const at = rowAt === null ? NaN : Date.parse(rowAt);
  return new Date(Number.isNaN(at) ? now.getTime() : Math.max(now.getTime(), at)).toISOString();
}

/**
 * Tells whether a row is hidden. A row logged, scanned or created again after it was hidden is back. `rowAt` is when that
 * was DONE (loggedAt), never when the meal was eaten: a Banana added at 12:55 to a 12:30 lunch, or to yesterday, is back.
 */
export function hiddenIn(marks: readonly HiddenItem[], kind: HiddenKind): (key: string, rowAt: string | null) => boolean {
  const at = new Map<string, number>();
  for (const m of marks) if (m.kind === kind) at.set(m.key, Math.max(at.get(m.key) ?? -Infinity, Date.parse(m.hiddenAt)));
  return (key, rowAt) => {
    const hidden = at.get(key);
    if (hidden === undefined) return false;
    const row = rowAt === null ? NaN : Date.parse(rowAt);
    return Number.isNaN(row) || row <= hidden;
  };
}
