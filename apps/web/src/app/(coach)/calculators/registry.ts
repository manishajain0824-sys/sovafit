import type { CalculatorIcon } from './icons';

/**
 * The Library's calculators. Adding one: a slug, its name and line here, and its form in `[slug]/page.tsx`'s FORMS.
 * The math lives in packages/shared (pure functions with unit tests); the pages only read boxes and show results.
 */
export const CALCULATORS = [
  {
    slug: 'macros',
    name: 'Macro calculator',
    sub: 'Calories and macros from InBody and activity; send as the client’s goal',
    icon: 'macros',
  },
  {
    slug: 'body-fat',
    name: 'Body fat (skinfolds)',
    sub: 'Estimate body fat from caliper skinfolds',
    icon: 'bodyFat',
  },
  {
    slug: 'vo2-max',
    name: 'VO2 max (1-mile walk)',
    sub: 'Rockport walk test: time and heart rate at the finish',
    icon: 'vo2',
  },
] as const satisfies readonly { slug: string; name: string; sub: string; icon: CalculatorIcon }[];

export type CalculatorSlug = (typeof CALCULATORS)[number]['slug'];

export const calculatorBySlug = (slug: string) => CALCULATORS.find((c) => c.slug === slug);
