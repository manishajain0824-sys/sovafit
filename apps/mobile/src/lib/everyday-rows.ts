// Everyday food search rows (MJ's approved food search): the shared hand list says WHICH foods match; the rows' own numbers
// come from the reference food looked up by `sourceName`. No search or nutrition logic here, only joining the two.
import { foodResultLine, type EverydayFood, type EverydayGroupKind, type EverydaySearchResult, type RefFood, type UnitSystem } from '@caltracker/shared';

export const EVERYDAY_TITLES: Record<EverydayGroupKind, string> = {
  recent: 'Your foods (Recent)',
  everyday: 'Everyday',
  closest: 'Closest match',
  similar: 'Similar',
};

/** The most rows looked up for one typed search. */
export const EVERYDAY_MAX_ROWS = 12;

export type EverydayRow = { id: string; name: string; line: string; servingLabel: string; food: RefFood };
export type EverydaySection = { kind: EverydayGroupKind; title: string; rows: EverydayRow[] };

/** Ids of the everyday foods the client logged recently (a recent food's name is the reference row's name). */
export function everydayRecentIds(recentNames: readonly string[], list: readonly EverydayFood[]): string[] {
  const names = new Set(recentNames.map((n) => n.trim().toLowerCase()));
  return list.filter((f) => names.has(f.sourceName.toLowerCase())).map((f) => f.id);
}

/** Source names to look up for these results, each once, first `max` rows. */
export function everydayWanted(result: EverydaySearchResult, max = EVERYDAY_MAX_ROWS): string[] {
  const out: string[] = [];
  for (const g of result.groups) for (const e of g.entries) if (out.length < max && !out.includes(e.sourceName)) out.push(e.sourceName);
  return out;
}

/** Titled sections of rows. A row whose source food or serving could not be found is left out (never invented). */
export function everydaySections(result: EverydaySearchResult, lookup: Readonly<Record<string, RefFood | undefined>>, unitSystem: UnitSystem, max = EVERYDAY_MAX_ROWS): EverydaySection[] {
  const wanted = new Set(everydayWanted(result, max));
  const sections: EverydaySection[] = [];
  for (const g of result.groups) {
    const rows: EverydayRow[] = [];
    for (const e of g.entries) {
      if (!wanted.has(e.sourceName)) continue;
      const food = lookup[e.sourceName];
      const serving = food?.snapshot.servings.find((s) => s.label === e.servingLabel);
      if (!food || !serving) continue;
      const p = food.snapshot.per100g;
      rows.push({ id: e.id, name: e.displayName, servingLabel: serving.label, food, line: foodResultLine({ serving, kcal: p.kcal, p: p.protein, c: p.carbs, f: p.fat, unitSystem, isLiquid: e.liquid === true }) });
    }
    if (rows.length > 0) sections.push({ kind: g.kind, title: EVERYDAY_TITLES[g.kind], rows });
  }
  return sections;
}
