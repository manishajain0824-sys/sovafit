// Create a food / Edit food no longer show a "Barcode" card (MJ, 24 Dec 2026). Only the card went: a scanned barcode
// is still saved with a new food, an edit still keeps the saved one, and the next scan still finds the food.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { customFoodPayload, emptyCustomFoodForm } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { cleanBarcode } from './barcode-scan';

const screen = readFileSync(join(__dirname, '../app/(app)/food/custom.tsx'), 'utf8');
const form = { ...emptyCustomFoodForm(), name: 'Masala oats', kcal: '380', protein: '12', carbs: '62', fat: '8' };
const CODE = '8901234567890';
/** The payload the save gets (a form that does not pass is a test mistake). */
const payload = (existingId: string | null, barcode: string | null): Record<string, unknown> => {
  const r = customFoodPayload(form, 'ws', existingId, barcode);
  if (!('food' in r)) throw new Error(`the form did not pass: ${JSON.stringify(r)}`);
  return r.food;
};

describe('Create a food and Edit food: the Barcode card', () => {
  it('is not shown', () => {
    expect(screen).not.toContain('custom-barcode');
    expect(screen).not.toMatch(/>\s*Barcode\s*</);
  });

  it('the delete question still says what happens to scanning', () => {
    expect(screen).toContain('the next scan of its barcode will not find it');
  });
});

describe('the barcode itself', () => {
  it('a new food from a scan that found nothing is saved with the scanned barcode', () => {
    // What the screen sends: the cleaned ?barcode= on a new food…
    expect(screen).toMatch(/const barcode = editId \? null : cleanBarcode\(params\.barcode\);/);
    expect(screen).toMatch(/customFoodPayload\(form, workspace\.workspaceId, editId, barcode\)/);
    // …and what that makes.
    expect(payload(null, cleanBarcode(CODE))).toMatchObject({ name: 'Masala oats', barcode: CODE });
  });

  it('an edit sends no barcode, so the saved one is kept (the next scan still finds the food)', () => {
    const food = payload('food-1', null);
    expect(food).toMatchObject({ id: 'food-1' });
    expect(food).not.toHaveProperty('barcode');
  });

  it('a new food typed in by hand has none', () => {
    expect(cleanBarcode(undefined)).toBeNull();
    expect(payload(null, cleanBarcode(undefined))).not.toHaveProperty('barcode');
  });
});
