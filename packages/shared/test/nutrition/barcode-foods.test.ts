import { describe, expect, it, vi } from 'vitest';
import {
  barcodeLookupChain,
  canEditCustomFood,
  cleanBarcode,
  customFoodFormFrom,
  customFoodLabel,
  isValidBarcode,
  pickWorkspaceBarcodeFood,
  type BarcodeFoodRow,
} from '../../src/nutrition/barcode-foods';
import { customFoodPayload, emptyCustomFoodForm, foodErrorMessage, type LoggableFood } from '../../src/nutrition/food-client';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const version = (id: string, name: string) => ({
  id,
  food_id: `f-${id}`,
  name,
  brand: null,
  kcal: 400,
  protein_g: '10',
  carbs_g: 60,
  fat_g: 12,
  fiber_g: null,
  sugar_g: 5,
  sat_fat_g: 2,
  sodium_mg: 300,
  micros: {},
  servings: [{ label: '1 bar', grams: 40 }],
});

const row = (over: Partial<BarcodeFoodRow>): BarcodeFoodRow => ({
  id: 'f1',
  owner_id: ME,
  owner_role: 'client',
  barcode: '8901234567890',
  created_at: '2026-12-16T10:00:00Z',
  food_versions: version('v1', 'Mine'),
  ...over,
});

describe('isValidBarcode / cleanBarcode', () => {
  it('accepts 8 to 14 digits only', () => {
    expect(isValidBarcode('12345678')).toBe(true);
    expect(isValidBarcode('12345678901234')).toBe(true);
    expect(isValidBarcode('1234567')).toBe(false);
    expect(isValidBarcode('123456789012345')).toBe(false);
    expect(isValidBarcode('1234567a')).toBe(false);
    expect(isValidBarcode(' 12345678')).toBe(false);
    expect(isValidBarcode('١٢٣٤٥٦٧٨')).toBe(false); // other digit scripts
    expect(isValidBarcode(12345678)).toBe(false);
    expect(isValidBarcode(null)).toBe(false);
  });
  it('trims scanner whitespace and refuses anything else', () => {
    expect(cleanBarcode(' 8901234567890\n')).toBe('8901234567890');
    expect(cleanBarcode('https://x.test')).toBeNull();
    expect(cleanBarcode(undefined)).toBeNull();
  });
});

describe('pickWorkspaceBarcodeFood', () => {
  it('returns null when nothing usable is saved', () => {
    expect(pickWorkspaceBarcodeFood([], ME)).toBeNull();
    expect(pickWorkspaceBarcodeFood([row({ food_versions: null })], ME)).toBeNull();
    expect(pickWorkspaceBarcodeFood(null, ME)).toBeNull();
  });
  it('prefers my own entry over the coach pantry, then the newest', () => {
    const coach = row({ id: 'fc', owner_id: OTHER, owner_role: 'coach', created_at: '2026-12-16T12:00:00Z', food_versions: version('vc', 'Coach') });
    const mine = row({ id: 'fm', food_versions: version('vm', 'Mine') });
    const picked = pickWorkspaceBarcodeFood([coach, mine], ME);
    expect(picked?.versionId).toBe('vm');
    expect(picked?.ownerId).toBe(ME);
    expect(picked?.barcode).toBe('8901234567890');
    expect(picked?.source).toBe('custom');
    expect(picked?.foodId).toBe('f-vm');
    const older = row({ id: 'fc2', owner_id: OTHER, owner_role: 'coach', created_at: '2026-12-15T12:00:00Z', food_versions: version('vc2', 'Old') });
    expect(pickWorkspaceBarcodeFood([older, coach], ME)?.versionId).toBe('vc');
  });
  it('skips rows with a malformed barcode', () => {
    expect(pickWorkspaceBarcodeFood([row({ barcode: '12' })], ME)).toBeNull();
  });
});

describe('barcodeLookupChain', () => {
  const food = { versionId: 'v' } as LoggableFood;
  it('asks the workspace first and never calls Open Food Facts on a hit', async () => {
    const external = vi.fn(() => Promise.resolve(null));
    const look = barcodeLookupChain(() => Promise.resolve(food), external);
    await expect(look('12345678')).resolves.toBe(food);
    expect(external).not.toHaveBeenCalled();
  });
  it('falls through to Open Food Facts on a workspace miss', async () => {
    const off = { versionId: 'off' } as LoggableFood;
    const external = vi.fn(() => Promise.resolve(off));
    await expect(barcodeLookupChain(() => Promise.resolve(null), external)('12345678')).resolves.toBe(off);
    expect(external).toHaveBeenCalledWith('12345678');
  });
  it('returns null when neither knows it', async () => {
    await expect(barcodeLookupChain(() => Promise.resolve(null), () => Promise.resolve(null))('12345678')).resolves.toBeNull();
  });
  it('does not hide a workspace failure behind an external call', async () => {
    const external = vi.fn(() => Promise.resolve(null));
    await expect(barcodeLookupChain(() => Promise.reject(new Error('offline')), external)('12345678')).rejects.toThrow('offline');
    expect(external).not.toHaveBeenCalled();
  });
  describe('with foods people shared', () => {
    const shared = { versionId: 'shared' } as LoggableFood;
    const none = () => Promise.resolve(null);
    it('asks them last, only when neither of the others knows it', async () => {
      const community = vi.fn(() => Promise.resolve(shared));
      await expect(barcodeLookupChain(none, () => Promise.resolve(food), community)('12345678')).resolves.toBe(food);
      await expect(barcodeLookupChain(() => Promise.resolve(food), none, community)('12345678')).resolves.toBe(food);
      expect(community).not.toHaveBeenCalled();
      await expect(barcodeLookupChain(none, none, community)('12345678')).resolves.toBe(shared);
      expect(community).toHaveBeenCalledWith('12345678');
    });
    it('still finds a shared food while Open Food Facts is down, and otherwise says it is down', async () => {
      const down = () => Promise.reject(new Error('off down'));
      await expect(barcodeLookupChain(none, down, () => Promise.resolve(shared))('12345678')).resolves.toBe(shared);
      await expect(barcodeLookupChain(none, down, none)('12345678')).rejects.toThrow('off down');
      await expect(barcodeLookupChain(none, down, () => Promise.reject(new Error('x')))('12345678')).rejects.toThrow('off down');
    });
    it('is "not found" when only the shared foods could not be read', async () => {
      await expect(barcodeLookupChain(none, none, () => Promise.reject(new Error('x')))('12345678')).resolves.toBeNull();
    });
  });
  it('never sends an invalid code anywhere', async () => {
    const ws = vi.fn(() => Promise.resolve(null));
    const external = vi.fn(() => Promise.resolve(null));
    await expect(barcodeLookupChain(ws, external)('12ab')).resolves.toBeNull();
    expect(ws).not.toHaveBeenCalled();
    expect(external).not.toHaveBeenCalled();
  });
});

describe('customFoodLabel / canEditCustomFood', () => {
  const base = { source: 'custom' as const, foodId: 'f1' };
  it('labels and allows editing only my own custom food', () => {
    expect(customFoodLabel({ ...base, ownerId: ME }, ME)).toBe('Created by you');
    expect(canEditCustomFood({ ...base, ownerId: ME }, ME)).toBe(true);
    expect(customFoodLabel({ ...base, ownerId: OTHER }, ME)).toBeNull();
    expect(canEditCustomFood({ ...base, ownerId: OTHER }, ME)).toBe(false);
    expect(customFoodLabel({ ...base, ownerId: null }, ME)).toBeNull();
    expect(canEditCustomFood({ ...base, ownerId: ME }, null)).toBe(false);
    expect(canEditCustomFood({ source: 'off', foodId: null, ownerId: ME }, ME)).toBe(false);
    expect(canEditCustomFood({ ...base, foodId: null, ownerId: ME }, ME)).toBe(false);
  });
});

describe('customFoodFormFrom', () => {
  const pick = (servings: { label: string; grams: number }[]) => {
    const picked = pickWorkspaceBarcodeFood([row({ food_versions: { ...version('v1', 'Mine'), servings } })], ME);
    if (!picked) throw new Error('expected a food');
    return picked;
  };
  it('fills the form per its serving (an older food keeps its serving name), blanks for unknown values', () => {
    const form = customFoodFormFrom(pick([{ label: '1 bar', grams: 40 }]));
    expect(form).toEqual({
      ...emptyCustomFoodForm(),
      name: 'Mine',
      kcal: '160',
      protein: '4',
      carbs: '24',
      fat: '4.8',
      fiber: '',
      sugar: '2',
      satFat: '0.8',
      sodium: '120',
      per: '40',
      perUnit: 'g',
      servingLabel: '1 bar',
      servingFor: '40',
      mode: 'piece',
      piece: 'bar',
      weight: '40',
    });
    // Round trip: the same per-100 numbers go back to the server.
    expect(customFoodPayload(form, 'ws', 'f-v1')).toMatchObject({ food: { id: 'f-v1', kcal: 400, protein: 10, carbs: 60, fat: 12, sugar: 5, sat_fat: 2, sodium: 300, servings: [{ label: '1 bar', grams: 40 }] } });
  });
  it('reads the unit back from "1 serving (250 ml)" and renames an old "1 serving"', () => {
    expect(customFoodFormFrom(pick([{ label: '1 serving (250 ml)', grams: 250 }]))).toMatchObject({ per: '250', perUnit: 'ml', servingLabel: '', kcal: '1000' });
    expect(customFoodFormFrom(pick([{ label: '1 serving', grams: 40 }]))).toMatchObject({ per: '40', perUnit: 'g', servingLabel: '' });
  });
  it('reopens a drink with the numbers as typed (no drift from the server rounding)', () => {
    // 110 kcal and 0.7 g protein per 330 ml, kept per 100 as the server rounds them: 33.3 kcal, 0.21 g.
    const picked = pickWorkspaceBarcodeFood([row({ food_versions: { ...version('v1', 'Cola'), kcal: 33.3, protein_g: '0.21', carbs_g: 10.61, fat_g: 0, sodium_mg: 3, servings: [{ label: '1 serving (330 ml)', grams: 330 }] } })], ME);
    if (!picked) throw new Error('expected a food');
    expect(customFoodFormFrom(picked)).toMatchObject({ per: '330', perUnit: 'ml', kcal: '110', protein: '0.7', carbs: '35', fat: '0', sodium: '10' });
  });
  it('reopens an old named serving as g, with the amount it was saved for', () => {
    expect(customFoodFormFrom(pick([{ label: '1 bar', grams: 40 }]))).toMatchObject({ per: '40', perUnit: 'g', servingLabel: '1 bar', servingFor: '40' });
  });
  it('a food with no serving opens at 100 g, exactly as saved', () => {
    const form = customFoodFormFrom(pick([]));
    expect(form).toMatchObject({ per: '100', perUnit: 'g', servingLabel: '', kcal: '400', protein: '10', fat: '12' });
    expect(customFoodPayload(form, 'ws', 'f-v1')).toMatchObject({ food: { kcal: 400 } });
    expect('servings' in (customFoodPayload(form, 'ws', 'f-v1') as { food: object }).food).toBe(false);
  });
});

describe('customFoodPayload with a barcode', () => {
  const ok = { ...emptyCustomFoodForm(), name: 'Bar', kcal: '400', protein: '10', carbs: '60', fat: '12' };
  it('sends a valid barcode with a new food', () => {
    expect(customFoodPayload(ok, 'ws', null, '8901234567890')).toMatchObject({ food: { barcode: '8901234567890' } });
  });
  it('leaves the barcode out when there is none (an edit keeps the saved one)', () => {
    const r = customFoodPayload(ok, 'ws', 'fid');
    expect('food' in r && 'barcode' in r.food).toBe(false);
  });
  it('refuses a malformed barcode', () => {
    expect(customFoodPayload(ok, 'ws', null, '12ab')).toEqual({ errors: ['That barcode is not valid. Scan it again.'], fields: {} });
  });
});

describe('foodErrorMessage for a duplicate barcode', () => {
  it('explains the duplicate', () => {
    expect(foodErrorMessage('23505')).toBe('You already saved a food for this barcode. Scan it to find it.');
  });
});
