export const fontFamilies = { sans: 'Bricolage Grotesque', serif: 'Playfair Display', hand: 'Caveat' } as const;

export type TypeRole =
  | 'screenTitle'
  | 'bigNumber'
  | 'sectionHeading'
  | 'body'
  | 'caption'
  | 'button'
  | 'hand';

export interface TypeStyle {
  /** serif (Playfair Display) is for screen titles and big display numbers only (UI rules §1.10). */
  family: 'sans' | 'serif' | 'hand';
  weight: 500 | 700 | 800;
  /** `phone` is the native app; `web` is every browser width unless `webPhone` says otherwise. */
  size: { phone: number; tablet: number; web: number; webPhone?: number };
  trackingEm?: number;
  rotateDeg?: number;
  muted?: boolean;
  tabular?: boolean;
}

const same = (n: number) => ({ phone: n, tablet: n, web: n });

export const typeScale: Record<TypeRole, TypeStyle> = {
  // 2026-11-23 theme (TH2–TH10): titles and big numbers in Playfair Display 700. Logging numbers stay in the sans
  // (typography's logText keeps the logger in Bricolage).
  screenTitle: { family: 'serif', weight: 700, size: { phone: 30, tablet: 32, web: 30, webPhone: 28 }, trackingEm: -0.01 },
  bigNumber: { family: 'serif', weight: 700, size: same(28), tabular: true },
  sectionHeading: { family: 'sans', weight: 700, size: same(16) },
  body: { family: 'sans', weight: 500, size: same(15) },
  // 13 px in a phone-width browser: 12 px was too small to read on an iPhone (phone audit, 2026-11-11).
  caption: { family: 'sans', weight: 500, size: { ...same(12), webPhone: 13 }, muted: true },
  button: { family: 'sans', weight: 800, size: { phone: 15, tablet: 16, web: 16 }, trackingEm: 0.03 },
  // Coach and app notes: the app font in bold, not handwriting, so they are easy to read (PO, 2026-11-09).
  hand: { family: 'sans', weight: 700, size: same(17) },
};
