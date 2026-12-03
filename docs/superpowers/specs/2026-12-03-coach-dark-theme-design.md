# Coach website: dark-theme refresh (design note)

Approved mockup: `sovafit-ops/mockups/coach-dark-theme` (3 Dec 2026, v11). Sibling of the light refresh
(`2026-12-03-coach-light-theme-design.md`, PR #177). Same layouts, content and navigation on every page; only colours,
edges and shadows change.

## What changes (Dark only, behind its own switch)

- Palette: page `#121211`, card `#201E1C`, elevated `#292522`, border/divider `#39332E`, text `#F3E9DE`, secondary
  text `#A99D91`, chips `#332E2A`, field edge `#7A6E63`.
- Sidebar `#0F0F0E` with a 1 px `#2A2622` line on its right edge; the phone tab bar is the same colour with the same
  line along its top edge (`border-top`). Two constants in `lib/dark-refresh.ts` (`DARK_SIDEBAR`, `DARK_SIDEBAR_EDGE`).
- Copper split: words use light copper `#D49A73`; `#B8734F` only for icons, bars, edges and fills.
- Primary buttons: "button copper" `#9A5835` with a light `#F3E9DE` label (4.6 : 1); pressed = deep copper `#8E5030`;
  disabled = `#332E2A` chip with a muted label at full strength.
- Selected tabs, filters, chips, days and rows: a soft copper tint `#3A2A20` with a 1 px `#B8734F` hairline (not a solid
  fill, no ivory ring, no edge stripe). Selected nav item: tint `#2A1E17`, copper icon, light-copper label, no bar.
- Unselected outlined controls: the `#7A6E63` edge with a muted label; alert words keep their red.
- Cards: 1 px hairline plus a soft, low black shadow. Session cards (Home Today, Training now), popovers, dialogs and the
  bell panel use the elevated surface. No glow, gradients, glass or stripes: the copper hero gradients go flat.
- Run an assessment photo dimmed to 55 % and a little desaturated, with a copper hairline.
- Numbers in bold sans (as the light refresh); the Clients count in regular muted sans. Serif headings stay.
- Kept: warning and missed/overdue colours, Done green, the blue info strip, exercise pictures.

## Switch

Built exactly like the light refresh's, but separate so the two can roll out independently: `DARK_REFRESH_EVERYONE =
false` in `lib/dark-refresh.ts`; internal accounts (the same answer the light refresh uses) get both looks. When on,
`<html data-look-dark="refresh">`; the browser keeps a `ct-look-dark=refresh` paint hint that the root layout and
`worker.ts` read next to `ct-theme` / `ct-look`, cleared as soon as the answer is no and on sign-out. `LightRefreshSync`
keeps both switches in step. The dark CSS applies only under that attribute AND Dark (`data-theme="dark"`, or
`"system"` with a dark device). Unlike the light switch, it never changes the default appearance.

## How the CSS stays identical when off

As the light refresh: token overrides and `--ctx-*` variables built once per Worker (`app/layout.tsx`), so no extra
server work. Every hand-made spot reads `var(--ctx-name, <today's value>)`. The dark refresh fills the light refresh's
hooks with dark values and adds a few dark-only ones (sidebar, selected tint/edge/ring, muted control edge and label,
session card, switch on, photo dimming, count font). The two button states that cannot be a fallback (pressed, disabled)
are rules scoped to the gate selector. Light (with or without its refresh) and gate-off Dark do not change; the shared
tokens in `packages/design-tokens` (read by the client app) do not change.
