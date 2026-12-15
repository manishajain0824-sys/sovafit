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
   * Painter soft shadows (rules 2, 9, 10): sm = chips and pills, md = small cards and buttons, lg = large cards.
   * Low opacity, wide blur, small y. Light is tinted with the approved mockups' cool Sumi (29, 38, 48). Dark adds a
   * faint 1 px light top edge (inset) to the black shadow, so the lift still shows on near-black.
   */
  sm: {
    light: '0 1px 1.5px rgba(29,38,48,.12), 0 3px 7px -2px rgba(29,38,48,.14)',
    dark: 'inset 0 1px 0 rgba(255,255,255,.06), 0 1px 2px rgba(0,0,0,.4), 0 4px 10px -3px rgba(0,0,0,.6)',
  },
  md: {
    light: '0 1px 1.7px rgba(29,38,48,.14), 0 4px 8.5px -2px rgba(29,38,48,.14), 0 14px 26px -8.5px rgba(29,38,48,.31)',
    dark: 'inset 0 1px 0 rgba(255,255,255,.08), 0 2px 3.4px rgba(0,0,0,.47), 0 12px 24px -7px rgba(0,0,0,.72)',
  },
  lg: {
    light: '0 2px 3px rgba(29,38,48,.14), 0 8px 16px -4px rgba(29,38,48,.16), 0 22px 38px -10px rgba(29,38,48,.34)',
    dark: 'inset 0 1px 0 rgba(255,255,255,.1), 0 3px 5px rgba(0,0,0,.5), 0 18px 34px -8px rgba(0,0,0,.78)',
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
