// The Food section on the public site (home and features). Only what is live in the app today:
// no barcode scanning (native, held), no health or dietitian claims.
export type FoodItem = { name: string; line: string };

export const FOOD_TITLE = 'Food, kept simple';
export const FOOD_SUB = 'Clients log meals in the app, and you see them against the targets you set.';
export const FOOD_NOTE = 'Calories and macros are approximate. They are a guide for everyday tracking, not medical advice.';

export const FOOD_ITEMS: FoodItem[] = [
  { name: 'Regional Indian dishes', line: 'Dishes from across India, as people actually eat them.' },
  { name: 'Log by search', line: 'Type a dish or a food, pick it, set the portion.' },
  { name: 'Calories and macros', line: 'Calories, protein, carbs and fat for each meal and for the day.' },
  { name: 'Against your targets', line: 'Meals are logged against the targets you set for the client.' },
];
