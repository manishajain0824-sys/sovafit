import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Luis, 29 Dec (drawing-v10, phone 3): the round Shopping list button with its count, top right of the Recipes title.
const page = readFileSync(join(__dirname, '../app/(app)/recipes/index.tsx'), 'utf8');

describe('Recipes list: the way into the Shopping list', () => {
  it('has the accent button with the open count in the title row, on every tab', () => {
    const header = page.slice(page.indexOf('<View style={styles.header}>'), page.indexOf('<Segmented'));
    expect(header).toContain('<ShoppingListButton testID="recipes-shopping-list" accent count={shoppingCount} />');
    expect(page).toContain('const shoppingCount = useShoppingCount();');
  });

  it('has "+ New recipe" before it in the title row, outside every tab condition (Luis, 1 Jan 2027)', () => {
    const header = page.slice(page.indexOf('<View style={styles.header}>'), page.indexOf('<Segmented'));
    const pill = header.indexOf("<NewRecipePill onPress={() => push('/recipes/edit')} />");
    expect(pill).toBeGreaterThan(-1);
    expect(pill).toBeLessThan(header.indexOf('<ShoppingListButton'));
    expect(header).not.toContain('tab ===');
  });
});
