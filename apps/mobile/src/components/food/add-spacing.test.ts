import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const add = readFileSync(join(__dirname, '../../app/(app)/food/add.tsx'), 'utf8');

describe('Add food sheet spacing (MJ, 19 Dec: Recent, Assigned and Saved)', () => {
  it('uses the group spacing tokens for labels and sections, no hand-set numbers', () => {
    expect(add).toContain('heading: { marginTop: groupSpace.headerToLabel, marginBottom: groupSpace.labelToCard }');
    expect(add).toContain('sectionHeading: { marginTop: groupSpace.betweenSections, marginBottom: groupSpace.labelToCard }');
    expect(add).toContain('<FoodSectionLabel style={styles.sectionHeading}>Meals you logged</FoodSectionLabel>');
  });

  it('empty states line up with their label: no card padding, no indent', () => {
    expect(add).toContain("emptyBox: { gap: groupSpace.insideRows, alignItems: 'flex-start' }");
  });

  it('Saved: the Logged meals | Recipes switch has a group gap above and below', () => {
    expect(add).toContain('<View style={styles.savedSwitch}>');
    expect(add).toContain('savedSwitch: { marginTop: groupSpace.headerToLabel, marginBottom: groupSpace.headerToLabel }');
  });

  it('Saved › Logged meals rows show food names and leave empty meals out (savedMealRows)', () => {
    expect(add).toContain("const rows = loggedMeals(items, savedQuery, hiddenIn(hiddenMarks, 'logged_meal'), sizes, Infinity);");
    expect(add).toContain("savedMealRows(keepOrder(rows, loggedMeals(firstItems ?? [], savedQuery, undefined, undefined, Infinity), mealRowKeys, { limit: SAVED_LIMIT, fresh: savedQuery.trim() !== '' ? 'ranked' : 'last' }), logged)");
    expect(add).toContain("renderMealRow(r.item, r.meta, r.overline, r.title, () => removeRow('logged_meal'");
  });
});
