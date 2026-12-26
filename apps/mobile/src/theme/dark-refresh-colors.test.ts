import { colors } from '@caltracker/design-tokens';
import { describe, expect, it, vi } from 'vitest';

// theme.ts's colours as iOS makes them (both halves and the refreshed values), so each half can be checked.
vi.mock('react-native', () => ({ DynamicColorIOS: (c: { light: string; dark: string }) => ({ dynamic: { ...c } }) }));
vi.mock('./dynamic-color', () => import('./dynamic-color.ios'));

const theme = await import('./theme');
const { setDarkRefreshColors, setRefreshColors } = await import('./dynamic-color.ios');
const { REFRESH_LIGHT } = await import('./light-refresh');

type D = { dynamic: { light: string; dark: string } };
const halves = (c: unknown) => ({ ...(c as D).dynamic });

// Design review of #182: the logger overview's stage, button and bar; the sheet chips' edge; the Swap pill's edge.
const REVIEWED = {
  overviewStage: [colors.dark.onBrand, REFRESH_LIGHT.onBrand, '#2C2E30'],
  overviewButton: [colors.dark.brandDot, REFRESH_LIGHT.brandDot, '#E27D3D'],
  overviewButtonText: [colors.dark.onBrand, REFRESH_LIGHT.onBrand, '#17191B'],
  overviewTrack: [colors.dark.text2, REFRESH_LIGHT.text2, '#3A3D40'],
  overviewBar: [colors.dark.brandDot, REFRESH_LIGHT.brandDot, '#E27D3D'],
  chipOffEdge: ['transparent', 'transparent', '#4A4D50'],
} as const;

describe('the dark refresh colours from the #182 design review', () => {
  it('are today’s values with the gate off, change only the dark half when on, and leave the light refresh as it was', () => {
    for (const [name, [today, lightRefresh, dark]] of Object.entries(REVIEWED)) {
      const c = theme[name as keyof typeof REVIEWED];
      expect(halves(c).dark, name).toBe(today);
      setDarkRefreshColors(true);
      expect(halves(c).dark, name).toBe(dark);
      setRefreshColors(true);
      expect(halves(c).light, name).toBe(lightRefresh);
      setRefreshColors(false);
      setDarkRefreshColors(false);
      expect(halves(c).dark, name).toBe(today);
    }
  });

  it('the progress bar on a started workout card is orange in every look (approved Swap drawing v8), never the Light refresh slate', () => {
    for (const [light, dark] of [[false, false], [true, false], [false, true], [true, true]] as const) {
      setRefreshColors(light);
      setDarkRefreshColors(dark);
      expect(halves(theme.photoCard.meter), `${light} ${dark}`).toEqual({ light: colors.dark.meter, dark: colors.dark.meter });
    }
    setRefreshColors(false);
    setDarkRefreshColors(false);
  });

  it('the Swap pill keeps its muted edge in Light and gate-off Dark; the dark refresh uses the field edge', () => {
    expect(halves(theme.photoCard.swapEdge)).toEqual({ light: '#B5ABA1', dark: '#B5ABA1' });
    setRefreshColors(true);
    expect(halves(theme.photoCard.swapEdge).light).toBe('#B5ABA1');
    setRefreshColors(false);
    setDarkRefreshColors(true);
    expect(halves(theme.photoCard.swapEdge)).toEqual({ light: '#B5ABA1', dark: '#7B7F83' });
    setDarkRefreshColors(false);
  });
});
