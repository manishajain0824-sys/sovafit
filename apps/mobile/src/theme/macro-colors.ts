// Macro colours on the Food calorie card (pure values, so painter-food.ts and its contrast test need no renderer).
// Light = for a white card (5.1 to 6.3 : 1); Dark = for the elevated charcoal card (5.6 to 7.0 : 1).
export const MACRO_COLORS = {
  light: { protein: '#A84920', carbs: '#2F6B4F', fat: '#8A6A1C' },
  dark: { protein: '#D49A73', carbs: '#8FB8A0', fat: '#D2B86A' },
} as const;
