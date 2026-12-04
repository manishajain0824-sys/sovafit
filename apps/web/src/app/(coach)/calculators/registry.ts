/**
 * The Library's calculators. Adding one: a slug, its name and line here, and its form in `[slug]/page.tsx`'s FORMS.
 * The math lives in packages/shared (pure functions with unit tests); the pages only read boxes and show results.
 */
export const CALCULATORS = [
  {
    slug: 'body-fat',
    name: 'Body fat (skinfolds)',
    sub: 'Calipers: Jackson–Pollock 3- or 7-site, Durnin–Womersley',
  },
  {
    slug: 'vo2-max',
    name: 'VO2 max (1-mile walk)',
    sub: 'Rockport walk test: time and heart rate at the finish',
  },
] as const;

export type CalculatorSlug = (typeof CALCULATORS)[number]['slug'];

export const calculatorBySlug = (slug: string) => CALCULATORS.find((c) => c.slug === slug);
