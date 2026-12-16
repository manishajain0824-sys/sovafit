/** 4-pt grid: keys are multiples of 4 (key n -> n * 4 px). */
export const space = { 1: 4, 2: 8, 2.5: 10, 3: 12, 3.5: 14, 4: 16, 4.5: 18, 6: 24, 8: 32, 10: 40, 12: 48 } as const;

/** `tile` (14): inner tiles and list rows. The icon badge uses 12 (`iconBadge.radius`, look.ts). */
export const radius = { input: 12, tile: 14, button: 16, card: 20, pill: 999 } as const;
// 2026-11-23 theme: cards have no border (they sit on the card colour), so card is 0.
export const borderWidth = { card: 0, secondaryButton: 1.5 } as const;
export const buttonBase = 4;
export const pressDepth = 2;

export const shadow = {
  sticker: '0 2px 6px rgba(0,0,0,.2)',
  /**
   * Painter shadow scale (rule 26, mockups today-you.html): sm = pills, chips, nested items and icon buttons; md = L1 cards
   * and small cards; lg = the hero card only. Light is tinted cool slate (41, 60, 80). Dark is black plus the inset top
   * highlight (`highlightDark`); Dark lg adds a faint accent ring.
   */
  sm: {
    light: '0 1px 2px rgba(41,60,80,.10), 0 3px 8px -3px rgba(41,60,80,.14)',
    dark: 'inset 0 1px 0 rgba(243,233,222,.07), 0 1px 1px rgba(0,0,0,.35), 0 3px 8px -3px rgba(0,0,0,.45)',
  },
  md: {
    light: '0 1px 2px rgba(41,60,80,.08), 0 6px 16px -6px rgba(41,60,80,.20), 0 16px 28px -18px rgba(41,60,80,.28)',
    dark: 'inset 0 1px 0 rgba(243,233,222,.07), 0 1px 1px rgba(0,0,0,.35), 0 6px 14px -4px rgba(0,0,0,.50), 0 18px 30px -18px rgba(0,0,0,.70)',
  },
  lg: {
    light: '0 2px 4px rgba(41,60,80,.08), 0 12px 28px -10px rgba(41,60,80,.30), 0 28px 44px -26px rgba(41,60,80,.36)',
    dark: 'inset 0 1px 0 rgba(243,233,222,.07), 0 2px 2px rgba(0,0,0,.40), 0 14px 30px -8px rgba(0,0,0,.60), 0 32px 48px -24px rgba(0,0,0,.80), 0 0 0 1px rgba(226,125,61,.10)',
  },
} as const;
/** Dark's faint light rim (the mockups' `--elev-bd`) drawn as the card edge, so a card shows even where a black shadow vanishes. */
export const shadowEdge = { light: '#BAC4CC', dark: 'rgba(255,255,255,.12)' } as const;
export const stickerRing = 3;

export const tapTarget = { min: 44, logging: 54 } as const;
export const buttonMinHeight = { phone: 48, tablet: 52, web: 48 } as const;
/** Dense toolbars and list rows (docs/design/ui-rules.md §4): still a full tap target. */
export const buttonCompactHeight = 44;

/** Keyboard focus ring (docs/design/ui-rules.md §3): a 2 px ink outline, 2 px away from the control. Never lime. */
export const focusRing = { width: 2, offset: 2 } as const;
/**
 * Web sizes (docs/design/ui-rules.md §1): phone < 600, tablet 600–1199, desktop ≥ 1200. `split` and
 * `webSidebarCollapse` are legacy: delete them once nothing uses them.
 */
export const breakpoints = { tablet: 600, desktop: 1200, split: 1000, webSidebarCollapse: 900 } as const;

/** Painter controls (rules 21, 26): a pill is 34 px tall to the eye with a 44 px hit area; an icon button is 36 visual, 44 hit. */
export const pillSize = { visual: 34, hit: 44, fontSize: 13, paddingY: 6, paddingX: 14 } as const;
export const iconButtonSize = { visual: 36, hit: 44 } as const;
/** Grouping scale (rule 26, px): 10 between cards in a section, 28 from the last card to the next label, 8 label to first card, 12 header to first label. */
export const groupSpace = { insideRows: 8, cardPadding: 16, cardPaddingSmall: 12, betweenCards: 10, betweenSections: 28, labelToCard: 8, headerToLabel: 12, gutter: 16 } as const;
