import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio, chartTheme, accentLong, iconTileOnGradient, accentSmall, cardLevels, colors, pill, shadow, tileWash, typeLadder } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { chartStyle, chartEmptyStyle, weekBarFill, calendarDayStyle, upcomingDayColor, longCardImage, leftEdgeLine, tileBottomLine, addPillStyle, sectionRuleStyle, accentLine, cardOverlay, chipStyle, heroGlowImage, iconButtonStyle, iconTileStyle, ladderText, painterCardStyle, pillStyle, recipesCardFill, sectionLabelSpacing, segmentStyle, skeletonStyle } = await import('./painter-style');

const themes = ['light', 'dark'] as const;

describe.each(themes)('Card variants in %s', (t) => {
  const c = colors[t];
  const lv = cardLevels[t];
  it('l1: card fill, edge hairline, md shadow, no overlay', () => {
    const s = painterCardStyle('l1', t);
    expect(s).toMatchObject({ backgroundColor: c.card, borderColor: lv.edge, borderWidth: 1, borderRadius: 20, padding: 16, gap: 8, boxShadow: shadow.md[t] });
    expect(cardOverlay('l1', t)).toBeNull();
  });
  it('hero: accent border, lg shadow, corner glow overlay', () => {
    expect(painterCardStyle('hero', t)).toMatchObject({ borderColor: lv.heroBorder, boxShadow: shadow.lg[t], padding: 16 });
    expect(cardOverlay('hero', t)?.backgroundImage).toBe(heroGlowImage(t));
    expect(heroGlowImage(t)).toContain(`240px 100px at 0px 0px, ${lv.heroGlow}, transparent 72%`);
  });
  it('row: sm shadow, 12 padding, laid out as a row', () => {
    expect(painterCardStyle('row', t)).toMatchObject({ flexDirection: 'row', padding: 12, boxShadow: shadow.sm[t], borderColor: lv.edge });
  });
  it('tile: 18 radius, 12 padding, 10% wash gone by 55%', () => {
    expect(painterCardStyle('tile', t)).toMatchObject({ borderRadius: 18, padding: 12, boxShadow: shadow.md[t] });
    expect(cardOverlay('tile', t)?.backgroundImage).toBe(`linear-gradient(0deg, ${tileWash[t].from}, ${tileWash[t].to} 55%)`);
  });
  it('row: curved left-edge line in the primary token, clipped to 16 px, hugging the 20 radius', () => {
    const a = accentLine('row', t)!;
    expect(a.line).toMatchObject({ borderLeftWidth: 3.5, borderColor: c.primary, borderRadius: 19, left: 0, top: 0, bottom: 0 });
    expect(a.line.borderColor).toBe(accentSmall[t].line);
    expect(a.clip).toMatchObject({ left: 0, width: 16, overflow: 'hidden' });
  });
  it('l1: left line only with the accent prop', () => {
    expect(accentLine('l1', t)).toBeNull();
    expect(accentLine('l1', t, true)?.line).toMatchObject({ borderLeftWidth: 3.5, borderColor: c.primary });
  });
  it('tile: curved bottom line = two corner crescents hugging the 18 radius + a strip, primary token, same 3.5 thickness', () => {
    expect(accentLine('tile', t)).toBeNull();
    const b = tileBottomLine(t);
    expect(b).toMatchObject({ r: 17, width: accentSmall[t].tile.lineWidth, color: accentSmall[t].tile.line });
    expect(b.leftPath).toContain('A17 17 0 0 0 17 17');
    expect(b.rightPath).toContain('A17 17 0 0 1 0 17');
    expect(b.strip).toMatchObject({ left: 17, right: 17, bottom: 0, height: b.width });
    expect(b.left).toMatchObject({ left: 0, bottom: 0, width: 17, height: 17 });
    expect(b.right).toMatchObject({ right: 0, bottom: 0 });
  });
  it('leftEdgeLine: the shared curved left line for hand-built cards', () => {
    const e = leftEdgeLine(18, 5, c.primary);
    expect(e.line).toMatchObject({ borderLeftWidth: 5, borderColor: c.primary, borderRadius: 18, left: 0, top: 0, bottom: 0 });
    expect(e.clip).toMatchObject({ left: 0, width: 16, overflow: 'hidden' });
  });
  it('hero and nested have no accent line', () => {
    expect(accentLine('hero', t, true)).toBeNull();
    expect(accentLine('nested', t, true)).toBeNull();
  });
  it('nested: nest fill and hairline, sm shadow, radius = parent minus 6', () => {
    expect(painterCardStyle('nested', t)).toMatchObject({ backgroundColor: lv.nest, borderColor: lv.nestBd, borderRadius: 14, boxShadow: shadow.sm[t] });
    expect(painterCardStyle('nested', t, 18).borderRadius).toBe(12);
  });
  it('only the hero has an accent border', () => {
    for (const v of ['l1', 'row', 'tile', 'nested'] as const) expect(painterCardStyle(v, t).borderColor).not.toBe(lv.heroBorder);
  });
});

describe.each(themes)('Pill, Chip and controls in %s', (t) => {
  it('pill is 34 visual with a 44 hit area, sm shadow, 13/800', () => {
    const s = pillStyle('action', t);
    expect(s.box.minHeight).toBe(34);
    expect(34 + 2 * s.hitSlop).toBe(44);
    expect(s.box.boxShadow).toBe(shadow.sm[t]);
    expect(s.text).toMatchObject({ fontSize: 13, color: pill[t].action.fg });
  });
  it('action pill: Dark = 1.5 px primary hairline, Light = solid primary without border', () => {
    const s = pillStyle('action', t);
    if (t === 'dark') expect(s.box).toMatchObject({ borderWidth: 1.5, borderColor: colors.dark.primary });
    else expect(s.box).toMatchObject({ backgroundColor: colors.light.primary, borderWidth: 0 });
  });
  it('chip: selected uses the selected tint and edge', () => {
    expect(chipStyle(true, t).box).toMatchObject({ backgroundColor: colors[t].selectedTint, borderColor: colors[t].selectedEdge });
    expect(chipStyle(false, t).box).toMatchObject({ backgroundColor: colors[t].fill, borderColor: colors[t].divider });
  });
  it('icon button: 36 visual, 44 hit; icon tile is the 40 badge', () => {
    const s = iconButtonStyle(t);
    expect(s.box.width).toBe(36);
    expect(36 + 2 * s.hitSlop).toBe(44);
    expect(iconTileStyle(t)).toMatchObject({ width: 40, borderRadius: 12, backgroundColor: iconTileOnGradient[t].fill });
  });
  it('segment: selected is a primary fill with onPrimary text', () => {
    expect(segmentStyle(true, t)).toMatchObject({ box: { backgroundColor: colors[t].primary }, text: { color: colors[t].onPrimary } });
    expect(segmentStyle(false, t).box.backgroundColor).toBe('transparent');
  });
  it('segment: options share the track equally, or hug their words where the track sits beside a heading', () => {
    expect(segmentStyle(true, t).box.flex).toBe(1);
    // Equal options have no width of their own: on a track that is not stretched they collapsed to a sliver (Fable look, 27 Dec 2026).
    expect(segmentStyle(true, t, true).box).toMatchObject({ flexGrow: 0, flexShrink: 1, flexBasis: 'auto', paddingHorizontal: 11 });
    // A one-letter option ("g") would be about 34 wide when hugged: it keeps the 44 touch width. Equal options need none.
    expect(segmentStyle(true, t, true).box.minWidth).toBe(44);
    expect(segmentStyle(false, t, true).box.minWidth).toBe(44);
    expect(segmentStyle(true, t).box.minWidth).toBeUndefined();
    expect(segmentStyle(true, t, true).box.flex).toBeUndefined();
    expect(segmentStyle(false, t, true).box.minHeight).toBe(segmentStyle(false, t).box.minHeight);
  });
  it('skeleton uses the loading fill', () => {
    expect(skeletonStyle(t, 100, 12)).toMatchObject({ backgroundColor: colors[t].loading, width: 100, height: 12 });
  });
});

describe('type ladder and spacing', () => {
  it('section label: 12/800 caps .08em text2, spacing 18 above / -2 below (28 and 8 with the 10 gap)', () => {
    const s = ladderText('sectionLabel', 'light');
    expect(s).toMatchObject({ fontSize: 12, textTransform: 'uppercase', color: colors.light.text2 });
    expect(s.letterSpacing).toBeCloseTo(0.96);
    expect(sectionLabelSpacing).toMatchObject({ marginTop: 18, marginBottom: -2 });
  });
  it('card value 20/24 serif, hero value 32/34', () => {
    expect(ladderText('cardValue', 'dark')).toMatchObject({ fontSize: 20, lineHeight: 24, fontFamily: 'serif-700' });
    expect(ladderText('heroValue', 'dark')).toMatchObject({ fontSize: 32, lineHeight: 34 });
    expect(typeLadder.heroValue.size).toBe(32);
  });
});

describe('painter kit sources', () => {
  const dir = __dirname;
  const files = ['card.tsx', 'kit-parts.tsx', 'skeleton.tsx', 'mountain-header.tsx', 'painter-style.ts'];
  it('draw no raw colours (hex or rgb literals)', () => {
    for (const f of files) expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/['"`]#[0-9a-fA-F]{3,8}['"`]|rgba?\(/);
  });
  it('overlays never take touches', () => {
    expect(readFileSync(join(dir, 'card.tsx'), 'utf8')).toMatch(/pointerEvents="none" style=\{\[StyleSheet\.absoluteFill/);
    const m = readFileSync(join(dir, 'mountain-header.tsx'), 'utf8');
    expect(readFileSync(join(dir, 'card.tsx'), 'utf8').match(/<View pointerEvents="none"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(m.match(/<View pointerEvents="none"/g)?.length).toBe(2);
  });
});

describe.each(themes)('Add pill and section hairline in %s', (t) => {
  it('add pill: 44 high, radius 99, filled primary, 13/800, 18 side padding, sh-sm', () => {
    const a = addPillStyle(t);
    expect(a.box).toMatchObject({ minHeight: 44, borderRadius: pill.radius, paddingHorizontal: 18, backgroundColor: colors[t].primary, boxShadow: shadow.sm[t] });
    expect(a.text).toMatchObject({ fontSize: 13, color: colors[t].onPrimary, fontFamily: 'sans-800' });
  });
  it('section hairline: a whole-pixel 2 px box of two 1 px rows, text2 at 30% then 6%', () => {
    const r = sectionRuleStyle(t);
    expect(r.box.height).toBe(2);
    expect(r.box.marginRight ?? 0).toBe(0); // ends on the card edge, never past it
    expect(r.strong.height).toBe(1);
    expect(r.soft.height).toBe(1);
    expect(r.strong.backgroundColor).toMatch(/, 0\.3\)$/);
    expect(r.soft.backgroundColor).toMatch(/, 0\.06\)$/);
  });
});

describe.each(['light', 'dark'] as const)('long card gradient in %s', (t) => {
  it('runs right to left (270deg) over the left accent wash', () => {
    const img = longCardImage(t);
    expect(img).toContain(`linear-gradient(270deg, ${accentLong[t].edgeFrom} 0%`);
    expect(img).toContain(`linear-gradient(90deg, ${accentLong[t].washFrom} 0%`);
  });
});

describe.each(themes)('chart styles in %s', (t) => {
  const c = colors[t];
  it('chartStyle reads the chartTheme tokens (primary line, divider grid, 11 px text2 axis, 42% rest bars)', () => {
    const s = chartStyle(t);
    expect(s.line).toBe(c.primary);
    expect(s.lineWidth).toBe(chartTheme.lineWidth);
    expect(s.grid).toBe(c.divider);
    expect(s.axisSize).toBe(11);
    expect(s.axisText).toBe(c.text2);
    expect(s.areaTop).toMatch(/^rgba\(.*, 0\.18\)$/);
    expect(s.areaBottom).toMatch(/, 0\)$/);
    expect(s.barChosen).toBe(s.line);
    expect(s.barRest).toMatch(/, 0\.42\)$/);
    expect(s.emptyTrack).toBe(c.track);
  });
  it('chartStyle picks the metric colour', () => {
    expect(chartStyle(t, 'volume').line).toBe(chartTheme.metric[t].volume);
  });
  it('chartEmptyStyle is a dashed outline in the track colour', () => {
    expect(chartEmptyStyle(t)).toMatchObject({ borderStyle: 'dashed', borderColor: c.track });
  });
  it('weekBarFill: all = primary, some = primary 42%, none and rest = track', () => {
    expect(weekBarFill('all', t)).toBe(c.primary);
    expect(weekBarFill('some', t)).toMatch(/, 0\.42\)$/);
    expect(weekBarFill('none', t)).toBe(c.track);
    expect(weekBarFill('rest', t)).toBe(c.track);
  });
  it('calendarDayStyle: done = primary fill + onPrimary text, today = 2 px primary ring, plain day = text', () => {
    expect(calendarDayStyle(true, false, t)).toMatchObject({ box: { backgroundColor: c.primary }, textColor: c.onPrimary });
    expect(calendarDayStyle(false, true, t).box).toMatchObject({ borderWidth: 2, borderColor: c.primary });
    expect(calendarDayStyle(false, false, t)).toMatchObject({ box: { backgroundColor: 'transparent' }, textColor: c.text });
  });
  it('upcomingDayColor: the caption grey, readable on the page (AA)', () => {
    expect(upcomingDayColor(t)).toBe(c.text3);
    expect(contrastRatio(upcomingDayColor(t), c.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('upcomingDayColor: in Light an upcoming day is clearly greyer than a past one (not Graphite, which reads as the same ink)', () => {
    expect(upcomingDayColor('light')).not.toBe(colors.light.text2);
    expect(contrastRatio(upcomingDayColor('light'), colors.light.text)).toBeGreaterThan(contrastRatio(colors.light.text2, colors.light.text) * 1.5);
  });
});

describe('Recipes card fill (#622)', () => {
  it('Dark is copper-filled with Obsidian text at >= 4.5 : 1; Light keeps the hero card', () => {
    const d = recipesCardFill('dark')!;
    expect(d.card).toMatchObject({ backgroundColor: colors.dark.primary, borderColor: colors.dark.primary });
    expect(d.ink).toBe(colors.dark.onPrimary);
    expect(contrastRatio(d.ink, colors.dark.primary)).toBeGreaterThanOrEqual(4.5);
    expect(recipesCardFill('light')).toBeNull();
  });
});

describe('Food week status pill (#622 phone check)', () => {
  it('is sized by its words and never shrinks, so text cannot spill out or break mid-word', async () => {
    const { weekStatusPillLayout } = await import('./painter-style');
    expect(weekStatusPillLayout).toMatchObject({ flexShrink: 0, flexBasis: 'auto' });
    expect(weekStatusPillLayout).not.toHaveProperty('minWidth');
  });

  it('the week card uses it, and its rows wrap', () => {
    const src = readFileSync(join(__dirname, '../food/week-plan.tsx'), 'utf8');
    expect(src).toMatch(/pill: \{ \.\.\.weekStatusPillLayout,/);
    expect(src).toMatch(/row: \{[^}]*flexWrap: 'wrap'/);
  });
});
