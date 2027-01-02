import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The approved drawing of the one recipe list (and the review against it). The browser spec measures the same things on the
// screen; these keep the rules from being dropped.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../nutrition.module.css');

describe('the one recipe list as drawn', () => {
  it('outlines the card\'s Share button instead of filling or tinting it', () => {
    expect(css).toMatch(/\.shareOutline > span \{ background: var\(--ct-card\); border: 1\.5px solid var\(--ct-control-edge\); color: var\(--ct-text\); box-shadow: none; \}/);
    expect(read('./recipe-list.tsx')).toContain('className={styles.shareOutline}');
  });

  it('gives "Share N recipes" the full width of a phone', () => {
    expect(css).toMatch(/@media \(max-width: 599\.98px\) \{\s*\.shareBar > div \{ flex: 1; \}/);
    expect(read('./recipe-list.tsx')).toContain('<PhoneActionBar className={styles.shareBar}>');
  });

  it('asks "stop seeing" in a sheet as high as its words, not on the whole phone screen', () => {
    expect(read('./share-dialog.tsx')).toContain("fullScreenOnPhone={mode === 'one' && !asking}");
  });

  it('has one kind of new recipe: "+ New" opens the recipe form, and the meal form only edits', () => {
    expect(read('./(list)/page.tsx')).toContain('<ButtonLink href="/nutrition/recipes/new" variant="create" aria-label="New recipe">+ New</ButtonLink>');
    const form = read('../../meals/meal-form.tsx');
    expect(form).not.toContain('Quick recipe');
    expect(form).toContain('title="Edit meal"');
  });

  it('ends "+ New" on the same right edge as the search box, clear of the desktop bell', () => {
    expect(css).toContain('.listPage { max-width: min(1100px, calc(100% - var(--coach-bell-room, 0px))); }');
    expect(css).toContain('.listPage header > div { padding-right: 0; }');
    expect(read('./(list)/page.tsx')).toContain('styles.listPage');
    expect(read('../../loading-screens.tsx')).toContain('nutritionStyles.listPage');
  });
});
