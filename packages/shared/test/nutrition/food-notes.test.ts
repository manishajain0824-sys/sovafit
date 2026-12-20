import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_FOOD_NOTES,
  FOOD_NOTE_CANNOT_EAT,
  FOOD_NOTE_DIET,
  FOOD_NOTE_LABELS,
  FOOD_NOTE_LEAVE_OUT,
  FOOD_NOTE_MEALS,
  FOOD_NOTE_OWN_LENGTH,
  FOOD_NOTE_OWN_MAX,
  FOOD_NOTE_PROTEINS,
  WEEKNIGHT_MINUTES,
  WEEKNIGHT_MINUTES_LABELS,
  addFoodNoteOwn,
  blockedEnjoyChips,
  foodNoteConflicts,
  foodNotesDirty,
  foodNotesFromRow,
  foodNotesRpcArgs,
  isFoodNotesEmpty,
  normaliseFoodNotes,
  toggleFoodNoteChip,
  type FoodNotes,
} from '../../src/nutrition/food-notes';

const SQL = readFileSync(join(__dirname, '../../../../supabase/migrations/20261221400000_client_food_notes.sql'), 'utf8');

/** The keys a column's CHECK allows: `<column> <@ array['a', 'b']::text[]`. */
function checkKeys(column: string): string[] {
  const m = new RegExp(`${column} <@ array\\[([^\\]]+)\\]`).exec(SQL);
  if (!m) throw new Error(`no CHECK list for ${column}`);
  return [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);
}

const notes = (p: Partial<FoodNotes>): FoodNotes => ({ ...EMPTY_FOOD_NOTES, ...p });

describe('food note lists', () => {
  it('are in the order drawn on screen 4 (mockup v14)', () => {
    expect(FOOD_NOTE_DIET.map((k) => FOOD_NOTE_LABELS.diet[k])).toEqual(['Vegetarian', 'Vegan', 'Jain', 'Halal']);
    expect(FOOD_NOTE_CANNOT_EAT.map((k) => FOOD_NOTE_LABELS.cannotEat[k])).toEqual([
      'Peanuts', 'Tree nuts', 'Fish', 'Shellfish', 'Soy', 'Eggs', 'Dairy', 'Gluten', 'Sesame', 'Pork', 'Beef', 'Lamb', 'Chicken',
    ]);
    expect(FOOD_NOTE_LEAVE_OUT.map((k) => FOOD_NOTE_LABELS.leaveOut[k])).toEqual(['Mushrooms', 'Onion and garlic', 'Spicy food', 'Olives']);
    expect(FOOD_NOTE_PROTEINS.map((k) => FOOD_NOTE_LABELS.likeProteins[k])).toEqual([
      'Chicken', 'Eggs', 'Fish', 'Beef', 'Tofu', 'Beans and lentils', 'Yogurt and cheese', 'Nuts and seeds',
    ]);
    expect(FOOD_NOTE_MEALS.map((k) => FOOD_NOTE_LABELS.likeMeals[k])).toEqual([
      'Rice dishes', 'Noodles and pasta', 'Wraps and sandwiches', 'Salads', 'Soups and stews', 'Stir-fries', 'Grills and roasts', 'Smoothies',
    ]);
    expect(WEEKNIGHT_MINUTES.map((m) => WEEKNIGHT_MINUTES_LABELS[m])).toEqual(['15 min', '30 min', '45 min +']);
  });

  it("match the migration's CHECK lists exactly (no meat, no seafood, no keto)", () => {
    expect([...FOOD_NOTE_DIET]).toEqual(checkKeys('diet'));
    expect([...FOOD_NOTE_CANNOT_EAT]).toEqual(checkKeys('cannot_eat'));
    expect([...FOOD_NOTE_LEAVE_OUT]).toEqual(checkKeys('leave_out'));
    expect([...FOOD_NOTE_PROTEINS]).toEqual(checkKeys('like_proteins'));
    expect([...FOOD_NOTE_MEALS]).toEqual(checkKeys('like_meals'));
    expect(FOOD_NOTE_CANNOT_EAT).not.toContain('meat');
    expect(FOOD_NOTE_LEAVE_OUT).not.toContain('seafood');
    expect(SQL).toContain('weeknight_minutes in (15, 30, 45)');
  });

  it('mirror the own-item limits of food_note_own_ok', () => {
    expect(FOOD_NOTE_OWN_MAX).toBe(5);
    expect(FOOD_NOTE_OWN_LENGTH).toBe(40);
    expect(SQL).toContain('cardinality(p) <= 5');
    expect(SQL).toContain('not between 1 and 40');
  });
});

describe('foodNotesFromRow', () => {
  it('reads a row and drops keys the app does not know', () => {
    expect(
      foodNotesFromRow({
        diet: ['halal', 'keto'],
        diet_own: ['Pescatarian'],
        cannot_eat: ['shellfish'],
        cannot_eat_own: ['Kiwi'],
        leave_out: ['spicy'],
        leave_out_own: [],
        like_proteins: ['chicken'],
        like_meals: ['salads'],
        weeknight_minutes: 30,
      }),
    ).toEqual(
      notes({ diet: ['halal'], dietOwn: ['Pescatarian'], cannotEat: ['shellfish'], cannotEatOwn: ['Kiwi'], leaveOut: ['spicy'], likeProteins: ['chicken'], likeMeals: ['salads'], weeknightMinutes: 30 }),
    );
  });

  it('treats a missing row as empty, and an unknown time as not answered', () => {
    expect(foodNotesFromRow(null)).toEqual(EMPTY_FOOD_NOTES);
    expect(foodNotesFromRow({ weeknight_minutes: 20 }).weeknightMinutes).toBeNull();
  });
});

describe('normaliseFoodNotes', () => {
  it('trims own items, drops blanks and case-insensitive repeats, keeps the first spelling', () => {
    const n = normaliseFoodNotes(notes({ cannotEatOwn: ['  Kiwi ', 'kiwi', '', '   ', 'Mango'] }));
    expect(n.cannotEatOwn).toEqual(['Kiwi', 'Mango']);
  });

  it('turns a typed item that names a chip in its row into that chip', () => {
    const n = normaliseFoodNotes(notes({ cannotEatOwn: ['Peanuts', 'tree nuts'], dietOwn: [' halal '], leaveOutOwn: ['SPICY FOOD'] }));
    expect(n.cannotEat).toEqual(['peanuts', 'tree_nuts']);
    expect(n.cannotEatOwn).toEqual([]);
    expect(n.diet).toEqual(['halal']);
    expect(n.dietOwn).toEqual([]);
    expect(n.leaveOut).toEqual(['spicy']);
  });

  it('keeps "meat" as an own item (there is no Meat chip)', () => {
    expect(normaliseFoodNotes(notes({ cannotEatOwn: ['meat'] })).cannotEatOwn).toEqual(['meat']);
  });

  it('caps own items at 5 of up to 40 characters', () => {
    const long = 'x'.repeat(45);
    const n = normaliseFoodNotes(notes({ leaveOutOwn: ['a', 'b', 'c', 'd', 'e', 'f', long] }));
    expect(n.leaveOutOwn).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(normaliseFoodNotes(notes({ leaveOutOwn: [long] })).leaveOutOwn).toEqual(['x'.repeat(40)]);
  });

  it('drops control characters, duplicate and unknown keys, and keeps keys in screen order', () => {
    const n = normaliseFoodNotes({ ...EMPTY_FOOD_NOTES, dietOwn: ['Low\nsalt'], cannotEat: ['soy', 'fish', 'soy', 'meat'] as never });
    expect(n.dietOwn).toEqual(['Lowsalt']);
    expect(n.cannotEat).toEqual(['fish', 'soy']);
  });
});

describe('foodNoteConflicts', () => {
  it("pairs each can't-eat chip with the protein it rules out", () => {
    const n = notes({ cannotEat: ['fish', 'eggs', 'soy', 'dairy', 'chicken', 'beef', 'pork', 'lamb', 'shellfish', 'gluten'] });
    expect(foodNoteConflicts(n)).toEqual([
      { protein: 'chicken', row: 'cannotEat', key: 'chicken' },
      { protein: 'eggs', row: 'cannotEat', key: 'eggs' },
      { protein: 'fish', row: 'cannotEat', key: 'fish' },
      { protein: 'beef', row: 'cannotEat', key: 'beef' },
      { protein: 'tofu', row: 'cannotEat', key: 'soy' },
      { protein: 'yogurt_cheese', row: 'cannotEat', key: 'dairy' },
    ]);
  });

  it('rules out nuts and seeds for peanuts, tree nuts or sesame', () => {
    for (const key of ['peanuts', 'tree_nuts', 'sesame'] as const) {
      expect(foodNoteConflicts(notes({ cannotEat: [key] }))).toEqual([{ protein: 'nuts_seeds', row: 'cannotEat', key }]);
    }
  });

  it('applies each diet', () => {
    const proteins = (d: FoodNotes['diet']) => foodNoteConflicts(notes({ diet: d })).map((c) => c.protein);
    expect(proteins(['vegetarian'])).toEqual(['chicken', 'fish', 'beef']);
    expect(proteins(['vegan'])).toEqual(['chicken', 'eggs', 'fish', 'beef', 'yogurt_cheese']);
    expect(proteins(['jain'])).toEqual(['chicken', 'eggs', 'fish', 'beef']);
    expect(proteins(['halal'])).toEqual([]);
  });

  it('lists a protein once, diet first', () => {
    expect(foodNoteConflicts(notes({ diet: ['vegetarian'], cannotEat: ['fish'] })).filter((c) => c.protein === 'fish')).toEqual([
      { protein: 'fish', row: 'diet', key: 'vegetarian' },
    ]);
  });

  it('is empty with no diet or can not eat', () => {
    expect(foodNoteConflicts(notes({ likeProteins: ['chicken'] }))).toEqual([]);
  });
});

describe('blockedEnjoyChips', () => {
  it('gives each turned-off protein a one-line reason', () => {
    const b = blockedEnjoyChips(notes({ diet: ['vegan'], cannotEat: ['soy'] }));
    expect(b.get('eggs')).toBe('Not with Vegan');
    expect(b.get('tofu')).toBe('Not with Soy');
    expect(b.has('beans_lentils')).toBe(false);
  });
});

describe('toggleFoodNoteChip', () => {
  it('turns a chip on and off', () => {
    const on = toggleFoodNoteChip(EMPTY_FOOD_NOTES, 'leaveOut', 'olives');
    expect(on.leaveOut).toEqual(['olives']);
    expect(toggleFoodNoteChip(on, 'leaveOut', 'olives').leaveOut).toEqual([]);
  });

  it('keeps screen order whatever the tap order', () => {
    const n = toggleFoodNoteChip(toggleFoodNoteChip(EMPTY_FOOD_NOTES, 'likeMeals', 'smoothies'), 'likeMeals', 'salads');
    expect(n.likeMeals).toEqual(['salads', 'smoothies']);
  });

  it('a diet or can not eat chip turns off the matching enjoy chips', () => {
    const liked = notes({ likeProteins: ['chicken', 'eggs', 'tofu', 'beans_lentils'] });
    expect(toggleFoodNoteChip(liked, 'diet', 'vegetarian').likeProteins).toEqual(['eggs', 'tofu', 'beans_lentils']);
    expect(toggleFoodNoteChip(liked, 'cannotEat', 'soy').likeProteins).toEqual(['chicken', 'eggs', 'beans_lentils']);
  });

  it('turning the diet off again does not bring the enjoy chip back', () => {
    const v = toggleFoodNoteChip(notes({ likeProteins: ['fish'] }), 'diet', 'vegetarian');
    expect(toggleFoodNoteChip(v, 'diet', 'vegetarian').likeProteins).toEqual([]);
  });

  it('a turned-off enjoy chip cannot be picked', () => {
    const n = notes({ cannotEat: ['fish'] });
    expect(toggleFoodNoteChip(n, 'likeProteins', 'fish')).toBe(n);
  });

  it('time: picks one value', () => {
    expect(toggleFoodNoteChip(EMPTY_FOOD_NOTES, 'weeknightMinutes', 45).weeknightMinutes).toBe(45);
  });
});

describe('addFoodNoteOwn', () => {
  it('adds a trimmed item', () => {
    expect(addFoodNoteOwn(EMPTY_FOOD_NOTES, 'cannotEat', '  Kiwi ')).toEqual({ notes: notes({ cannotEatOwn: ['Kiwi'] }), error: null });
  });

  it('the Your diet row takes its own items too, capped at 5 like the other rows (MJ, 20 Dec, Q4)', () => {
    expect(addFoodNoteOwn(EMPTY_FOOD_NOTES, 'diet', 'Pescatarian')).toEqual({ notes: notes({ dietOwn: ['Pescatarian'] }), error: null });
    const five = notes({ dietOwn: ['a', 'b', 'c', 'd', 'e'] });
    expect(addFoodNoteOwn(five, 'diet', 'f')).toEqual({ notes: five, error: 'full' });
    expect(FOOD_NOTE_OWN_MAX).toBe(5);
  });

  it('a typed chip name picks the chip (and its clashes)', () => {
    const r = addFoodNoteOwn(notes({ likeProteins: ['fish'] }), 'diet', 'Vegetarian');
    expect(r.error).toBeNull();
    expect(r.notes.diet).toEqual(['vegetarian']);
    expect(r.notes.dietOwn).toEqual([]);
    expect(r.notes.likeProteins).toEqual([]);
  });

  it('refuses blank, too long, a repeat and a sixth item', () => {
    expect(addFoodNoteOwn(EMPTY_FOOD_NOTES, 'leaveOut', '   ').error).toBe('blank');
    expect(addFoodNoteOwn(EMPTY_FOOD_NOTES, 'leaveOut', 'x'.repeat(41)).error).toBe('too_long');
    expect(addFoodNoteOwn(notes({ leaveOutOwn: ['Kiwi'] }), 'leaveOut', 'KIWI').error).toBe('duplicate');
    expect(addFoodNoteOwn(notes({ leaveOutOwn: ['a', 'b', 'c', 'd', 'e'] }), 'leaveOut', 'f').error).toBe('full');
  });

  it('counts an emoji as characters and allows it', () => {
    expect(addFoodNoteOwn(EMPTY_FOOD_NOTES, 'leaveOut', '🌶️ chilli').error).toBeNull();
  });
});

describe('isFoodNotesEmpty and foodNotesDirty', () => {
  it('empty means nothing picked, typed or timed', () => {
    expect(isFoodNotesEmpty(EMPTY_FOOD_NOTES)).toBe(true);
    expect(isFoodNotesEmpty(notes({ weeknightMinutes: 30 }))).toBe(false);
    expect(isFoodNotesEmpty(notes({ dietOwn: ['Pescatarian'] }))).toBe(false);
  });

  it('dirty ignores order', () => {
    const a = notes({ cannotEat: ['fish', 'soy'], cannotEatOwn: ['Kiwi', 'Mango'] });
    const b = notes({ cannotEat: ['soy', 'fish'], cannotEatOwn: ['Mango', 'Kiwi'] });
    expect(foodNotesDirty(a, b)).toBe(false);
    expect(foodNotesDirty(a, { ...b, weeknightMinutes: 15 })).toBe(true);
    expect(foodNotesDirty(a, { ...b, leaveOut: ['olives'] })).toBe(true);
  });
});

describe('foodNotesRpcArgs', () => {
  it("is exactly what save_my_food_notes takes", () => {
    expect(foodNotesRpcArgs('w1', notes({ diet: ['halal'], cannotEatOwn: [' Kiwi'], weeknightMinutes: 45 }))).toEqual({
      p_workspace_id: 'w1',
      p_diet: ['halal'],
      p_diet_own: [],
      p_cannot_eat: [],
      p_cannot_eat_own: ['Kiwi'],
      p_leave_out: [],
      p_leave_out_own: [],
      p_like_proteins: [],
      p_like_meals: [],
      p_weeknight_minutes: 45,
    });
  });

  it('sends no time as null (not answered)', () => {
    expect(foodNotesRpcArgs('w1', EMPTY_FOOD_NOTES).p_weeknight_minutes).toBeNull();
  });
});
