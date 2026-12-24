import { describe, expect, it } from 'vitest';
import { certainZeros } from '../../src/nutrition/certain-zeros';

const zeros = (category: string, name: string, carbs: number | null = 0) => [...certainZeros({ category, name, carbs })];

describe('certainZeros', () => {
  it.each([
    ['Poultry Products', 'Chicken, breast, boneless, skinless, raw', 0],
    ['Poultry Products', 'Chicken, drumstick, meat and skin, raw', 0],
    ['Beef Products', 'Beef, ground, 80% lean meat / 20% fat, raw', 0],
    ['Pork Products', 'Pork, loin, tenderloin, boneless, raw', 0],
    ['Lamb, Veal, and Game Products', 'Lamb, ground, raw', 0],
    ['Finfish and Shellfish Products', 'Fish, salmon, Atlantic, farm raised, raw', 0],
    ['Finfish and Shellfish Products', 'Scallops, sea, frozen, wild caught', 1.97],
    ['Dairy and Egg Products', 'Eggs, Grade A, Large, egg white', 2.36],
    ['Dairy and Egg Products', 'Milk, whole, 3.25% milkfat, with added vitamin D', 4.67],
    ['Dairy and Egg Products', 'Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D', 5.19],
    ['Fats and Oils', 'Oil, coconut', 0.84],
  ])('%s: %s has no fiber', (category, name, carbs) => {
    expect(zeros(category, name, carbs)).toEqual(['fiber']);
  });
  it('plain sugar has no fiber and no saturated fat', () => {
    expect(zeros('Sweets', 'Sugars, granulated', 99.6)).toEqual(['fiber', 'satFat']);
  });
  it.each([
    ['Poultry Products', 'Turkey sticks, breaded, battered, fried', 17],
    ['Poultry Products', 'Chicken, broilers or fryers, back, meat and skin, cooked, fried, flour', 0.5],
    ['Poultry Products', 'Chicken, ground, with additives, raw', 0],
    ['Pork Products', 'Pork, cured, bacon, cooked, restaurant', 0.5],
    ['Sausages and Luncheon Meats', 'Bologna, beef', 0],
    ['Finfish and Shellfish Products', 'Fish, tuna, light, canned in water, drained solids', 0.08],
    ['Dairy and Egg Products', 'Milk, chocolate, fluid, commercial, whole', 5],
    ['Dairy and Egg Products', 'Milk, dry, whole, with added vitamin D', 5],
    ['Dairy and Egg Products', 'Yogurt, plain, whole milk', 5.57],
    ['Dairy and Egg Products', 'Cheese, cheddar', 2.44],
    ['Fats and Oils', 'Oil, flaxseed, contains added sliced flaxseed', 0.39],
    ['Fats and Oils', 'Dressing, Ranch', 0.5],
    ['Sweets', 'Sweeteners, for baking, contains sugar and sucralose', 99.53],
    ['Legumes and Legume Products', 'Lentils, raw', 63],
  ])('%s: %s stays unknown', (category, name, carbs) => {
    expect(zeros(category, name, carbs)).toEqual([]);
  });
  it('needs the category, the plain name and the carbs together', () => {
    expect(zeros('', 'Chicken, breast, raw')).toEqual([]);
    expect(zeros('Snacks', 'Beef, jerky')).toEqual([]);
    expect(zeros('Beef Products', 'Beef, liver, raw', 3.9)).toEqual([]);
    expect(zeros('Beef Products', 'Beef, ground, raw', null)).toEqual([]);
  });
});
