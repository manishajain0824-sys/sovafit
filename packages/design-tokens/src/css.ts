import { colors, type ThemeName } from './colors';
import { borderWidth, buttonBase, buttonCompactHeight, buttonMinHeight, focusRing, pressDepth, radius, shadow, shadowEdge, space, tapTarget } from './scale';
import { accentLarge, accentSmall, cardLevels, pill, tileWash } from './painter';
import { copper, coverage, edge, controlGlow, elevation, glow, iconBadge, iconBadgeTint, status, surface } from './look';
import { typeScale } from './typography';

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** One theme's colours as `--ct-*` declarations (no selector). */
export function colorVars(theme: ThemeName): string {
  return Object.entries(colors[theme]).map(([k, v]) => `--ct-${kebab(k)}:${v};`).join('');
}

/** One theme's functional status colours (`--ct-status-*`), so a themed site's dark rule swaps them with the palette. */
export function statusVars(theme: ThemeName): string {
  return Object.entries<{ bg: string; fg: string }>(status[theme]).map(([name, tone]) => `--ct-status-${name}-bg:${tone.bg};--ct-status-${name}-fg:${tone.fg};`).join('');
}

/** The `<html data-theme>` values the coach site writes: an appearance the person picked. */
export const THEME_ATTRIBUTE = 'data-theme';

/**
 * Both themes for a site with an Appearance switch. Light is the base (`toCssVariables`); `<html data-theme="dark">`
 * swaps in the dark colours, and `data-theme="system"` follows the computer's setting. The server writes the
 * attribute from a cookie, so the first paint is already in the right theme (no flash).
 */
/** One theme's painter card levels, wash and action pill (`--ct-card-*`, `--ct-pill-action-*`) for the web kit (P3). */
export function painterVars(theme: ThemeName): string {
  const lv = cardLevels[theme];
  const a = pill[theme].action;
  return (
    `--ct-card-edge:${lv.edge};--ct-card-nest:${lv.nest};--ct-card-nest-bd:${lv.nestBd};--ct-hero-border:${lv.heroBorder};--ct-hero-glow:${lv.heroGlow};--ct-card-highlight:${lv.highlight};` +
    `--ct-tile-wash-from:${tileWash[theme].from};--ct-tile-wash-to:${tileWash[theme].to};` +
    `--ct-pill-action-bg:${a.bg};--ct-pill-action-fg:${a.fg};--ct-pill-action-border:${a.border ?? 'transparent'};--ct-pill-action-border-width:${'borderWidth' in a ? a.borderWidth : 0}px;`
  );
}

/** One theme's look (look.ts, painter.ts): lift, edges, glow, surfaces, accent lines, icon badge tint, coverage. Dark must override these too. */
export function lookVars(t: ThemeName): string {
  const vars: string[] = [];
  vars.push(`--ct-shadow-card:${elevation[t].card};`, `--ct-shadow-feature:${elevation[t].feature};`);
  vars.push(`--ct-edge-hairline:${edge[t].hairline};`, `--ct-edge-copper:${edge[t].copper};`, `--ct-edge-selected:${edge[t].selected};`);
  vars.push(`--ct-glow-color:${glow[t].color};`, `--ct-glow-opacity:${glow[t].opacity};`);
  vars.push(`--ct-glow-control:${controlGlow[t].control};`, `--ct-glow-day:${controlGlow[t].day};`, `--ct-glow-save:${controlGlow[t].save};`);
  for (const [k, v] of Object.entries(surface[t])) vars.push(`--ct-surface-${k}:${v};`);
  vars.push(`--ct-icon-badge-tint:${iconBadgeTint[t]};`);
  vars.push(`--ct-shadow-sm:${shadow.sm[t]};`, `--ct-shadow-md:${shadow.md[t]};`, `--ct-shadow-lg:${shadow.lg[t]};`, `--ct-shadow-edge:${shadowEdge[t]};`);
  vars.push(`--ct-accent-small-line:${accentSmall[t].line};`, `--ct-accent-small-from:${accentSmall[t].gradientFrom};`, `--ct-accent-small-to:${accentSmall[t].gradientTo};`);
  vars.push(`--ct-accent-large-border:${accentLarge[t].border};`, `--ct-accent-large-glow:${accentLarge[t].glowColor};`, `--ct-accent-large-glow-opacity:${accentLarge[t].glowOpacity};`);
  vars.push(`--ct-coverage-covered:${coverage[t].covered};`, `--ct-coverage-missing:${coverage[t].missing};`);
  return vars.join('');
}

export function toThemedCssVariables(): string {
  const dark = `${colorVars('dark')}${statusVars('dark')}${painterVars('dark')}${lookVars('dark')}color-scheme:dark;`;
  const light = `${colorVars('light')}${statusVars('light')}${painterVars('light')}${lookVars('light')}color-scheme:light;`;
  return (
    toCssVariables('light') +
    `:root{color-scheme:light;}` +
    `:root[${THEME_ATTRIBUTE}="dark"]{${dark}}` +
    `@media (prefers-color-scheme: dark){:root[${THEME_ATTRIBUTE}="system"]{${dark}}}` +
    // The public site follows the device when nothing is pinned: with no JS the server still writes the default
    // (dark), so on a light device hand it the light tokens back. A pinned choice sets data-sf-theme and is left alone.
    `@media (prefers-color-scheme: light){:root[${THEME_ATTRIBUTE}="dark"]:has([data-follow-device]):not([data-sf-theme]){${light}}}`
  );
}

/** Below the web app's tablet breakpoint (an iPhone in a browser). */
export const WEB_PHONE_MEDIA = '(max-width: 599.98px)';

/**
 * A `:root{...}` rule exposing the tokens as `--ct-*` custom properties, then one phone-width media rule for the
 * sizes that differ in a browser on a phone (`size.webPhone`).
 */
export function toCssVariables(theme: ThemeName = 'light'): string {
  const vars: string[] = [colorVars(theme)];
  for (const [k, v] of Object.entries(radius)) vars.push(`--ct-radius-${k}:${v}px;`);
  for (const [k, v] of Object.entries(space)) vars.push(`--ct-space-${k.replace('.', '-')}:${v}px;`);
  for (const [k, v] of Object.entries(borderWidth)) vars.push(`--ct-border-width-${kebab(k)}:${v}px;`);
  vars.push(`--ct-base:${buttonBase}px;`);
  vars.push(`--ct-press:${pressDepth}px;`);
  vars.push(`--ct-button-min-height:${buttonMinHeight.web}px;`);
  vars.push(`--ct-button-compact-height:${buttonCompactHeight}px;`);
  vars.push(`--ct-focus-ring-width:${focusRing.width}px;`);
  vars.push(`--ct-focus-ring-offset:${focusRing.offset}px;`);
  // On ink, blue and red fills the ink ring would vanish against the button: the 2 px gap between them is painted white.
  vars.push(`--ct-focus-ring-gap:0 0 0 ${focusRing.offset}px var(--ct-bg);`);
  for (const [k, v] of Object.entries(tapTarget)) vars.push(`--ct-tap-${k}:${v}px;`);
  vars.push(`--ct-shadow-sticker:${shadow.sticker};`);
  vars.push(`--ct-copper:${copper};`, `--ct-icon-badge-size:${iconBadge.size}px;`, `--ct-icon-badge-radius:${iconBadge.radius}px;`);
  vars.push(lookVars(theme), statusVars(theme), painterVars(theme));
  for (const [k, v] of Object.entries(typeScale)) {
    const role = kebab(k);
    vars.push(`--ct-size-${role}:${v.size.web}px;`);
    vars.push(`--ct-weight-${role}:${v.weight};`);
    vars.push(`--ct-family-${role}:var(--ct-font-${v.family}),${v.family === 'serif' ? 'Georgia,serif' : 'system-ui,sans-serif'};`);
    if (v.trackingEm !== undefined) vars.push(`--ct-tracking-${role}:${v.trackingEm}em;`);
    if (v.rotateDeg !== undefined) vars.push(`--ct-rotate-${role}:${v.rotateDeg}deg;`);
  }
  const phone = Object.entries(typeScale)
    .filter(([, v]) => v.size.webPhone !== undefined && v.size.webPhone !== v.size.web)
    .map(([k, v]) => `--ct-size-${kebab(k)}:${v.size.webPhone}px;`);
  const phoneRule = phone.length > 0 ? `@media ${WEB_PHONE_MEDIA}{:root{${phone.join('')}}}` : '';
  return `:root{${vars.join('')}}${phoneRule}`;
}
