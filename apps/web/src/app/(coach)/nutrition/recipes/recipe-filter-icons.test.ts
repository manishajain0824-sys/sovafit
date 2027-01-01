import { readFileSync } from 'node:fs';
import { RECIPE_CATEGORIES } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';

// The coach's Filters sheet shows "the same icons as your clients": the web copy of the app's drawings must not drift.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
/** Each icon's line in the source, keyed by its category. */
const icons = (source: string) =>
  Object.fromEntries([...source.matchAll(/^ {2}(\w+): (\{ viewBox: .*\}),?$/gm)].map((m) => [m[1]!, m[2]!]));
/** The app draws with react-native-svg; a web page with the DOM's own elements. */
const asDom = (line: string) => line.replace(/<(\/?)(Path|G|Circle)\b/g, (_, slash: string, tag: string) => `<${slash}${tag.toLowerCase()}`);

describe('the coach filter icons', () => {
  const web = icons(read('./recipe-filter-icons.tsx'));
  const app = icons(read('../../../../../../mobile/src/components/food/recipe-filter-icons.tsx'));

  it('draws every category of the sheet', () => {
    expect(Object.keys(web).sort()).toEqual([...RECIPE_CATEGORIES].sort());
  });
  it('draws each one exactly as the client app does', () => {
    for (const [key, line] of Object.entries(web)) expect(line, key).toBe(asDom(app[key]!));
  });
});
