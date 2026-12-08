import { SECTION_PRESETS } from './sections';

/**
 * Section types: what the workout builder's "+ Section" menu offers, a workspace setting (workout_section_types,
 * coach feedback #9). The coach adds, renames, reorders and hides them. With nothing saved: the built-in five, all
 * shown. A workout keeps the section names it was built with, so editing the list never changes a saved workout.
 */
export type SectionType = { name: string; shown: boolean };

/** The database's limits (section_type_names_valid): at most 20 types, each 1 to 40 characters (a section's limit). */
export const MAX_SECTION_TYPES = 20;
export const MAX_SECTION_TYPE_NAME = 40;

/** The saved row (null: none yet) as the list the coach edits. */
export function sectionTypesFromRow(row: { names: readonly string[]; hidden: readonly string[] } | null): SectionType[] {
  if (!row) return SECTION_PRESETS.map((name) => ({ name, shown: true }));
  const hidden = new Set(row.hidden);
  return row.names.map((name) => ({ name, shown: !hidden.has(name) }));
}

/** The names the "+ Section" menu shows, in order. */
export function sectionMenuNames(types: readonly SectionType[]): string[] {
  return types.filter((t) => t.shown).map((t) => t.name);
}

/** The list as save_workout_section_types takes it: trimmed names, the hidden ones by name. */
export function sectionTypesToRow(types: readonly SectionType[]): { names: string[]; hidden: string[] } {
  const names = types.map((t) => t.name.trim());
  return { names, hidden: names.filter((_, i) => !types[i]!.shown) };
}

/** What is wrong with the list (the first problem), or null when it can be saved. */
export function sectionTypesProblem(types: readonly SectionType[]): string | null {
  if (types.length > MAX_SECTION_TYPES) return `Use at most ${MAX_SECTION_TYPES} section types.`;
  const seen = new Set<string>();
  for (const t of types) {
    const name = t.name.trim();
    if (name === '') return 'Name each section type.';
    if (name.length > MAX_SECTION_TYPE_NAME) return `Keep section type names to ${MAX_SECTION_TYPE_NAME} characters.`;
    const key = name.toLocaleLowerCase('en');
    if (seen.has(key)) return `“${name}” is in the list twice.`;
    seen.add(key);
  }
  return null;
}
