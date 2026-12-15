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

export type LadderRole = 'pageTitle' | 'heroValue' | 'cardValue' | 'cardTitle' | 'cardTitleSmall' | 'secondary' | 'meta' | 'eyebrow' | 'sectionLabel' | 'link';

export interface LadderStyle {
  family: 'sans' | 'serif';
  weight: 600 | 700 | 800;
  size: number;
  lineHeight: number;
  trackingEm?: number;
  uppercase?: boolean;
}

/**
 * The painter type ladder (rule 27, "no other sizes"): page title Playfair 700 30/33; hero value 32/34 (one per screen);
 * card value 20/24; card title Bricolage 800 15/20 (14 in tiles), sentence case; secondary 600 13/18 text2; meta 600 12/16
 * text2; eyebrow 800 11/14 caps .07em (hero only); section label 800 12 caps .08em text2 (rule 26); link 800 13.
 */
export const typeLadder: Record<LadderRole, LadderStyle> = {
  pageTitle: { family: 'serif', weight: 700, size: 30, lineHeight: 33 },
  heroValue: { family: 'serif', weight: 700, size: 32, lineHeight: 34 },
  cardValue: { family: 'serif', weight: 700, size: 20, lineHeight: 24 },
  cardTitle: { family: 'sans', weight: 800, size: 15, lineHeight: 20 },
  cardTitleSmall: { family: 'sans', weight: 800, size: 14, lineHeight: 19 },
  secondary: { family: 'sans', weight: 600, size: 13, lineHeight: 18 },
  meta: { family: 'sans', weight: 600, size: 12, lineHeight: 16 },
  eyebrow: { family: 'sans', weight: 800, size: 11, lineHeight: 14, trackingEm: 0.07, uppercase: true },
  sectionLabel: { family: 'sans', weight: 800, size: 12, lineHeight: 16, trackingEm: 0.08, uppercase: true },
  link: { family: 'sans', weight: 800, size: 13, lineHeight: 18 },
};
