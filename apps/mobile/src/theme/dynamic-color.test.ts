import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ DynamicColorIOS: (c: { light: string; dark: string }) => ({ dynamic: { ...c } }) }));

const { dynamicColor, pinDynamicColors, setDarkRefreshColors, setRefreshColors } = await import('./dynamic-color.ios');

type D = { dynamic: { light: string; dark: string } };
const halves = (c: unknown) => ({ ...(c as D).dynamic });

describe('dynamicColor with the light and dark refreshes (iOS)', () => {
  it('the dark refresh rewrites only dark halves; the light refresh only light halves; off puts both back', () => {
    const c = dynamicColor('#L', '#D', '#RL', '#RD');
    const plain = dynamicColor('#L2', '#D2');
    expect(halves(c)).toEqual({ light: '#L', dark: '#D' });
    setDarkRefreshColors(true);
    expect(halves(c)).toEqual({ light: '#L', dark: '#RD' });
    expect(halves(plain)).toEqual({ light: '#L2', dark: '#D2' });
    setRefreshColors(true);
    expect(halves(c)).toEqual({ light: '#RL', dark: '#RD' });
    setDarkRefreshColors(false);
    expect(halves(c)).toEqual({ light: '#RL', dark: '#D' });
    setRefreshColors(false);
    expect(halves(c)).toEqual({ light: '#L', dark: '#D' });
  });

  it('a colour made while the dark refresh is on starts with its refreshed dark half; a pin to Dark uses it on both', () => {
    setDarkRefreshColors(true);
    const c = dynamicColor('#L', '#D', undefined, '#RD');
    expect(halves(c)).toEqual({ light: '#L', dark: '#RD' });
    pinDynamicColors('dark');
    expect(halves(c)).toEqual({ light: '#RD', dark: '#RD' });
    pinDynamicColors('light');
    expect(halves(c)).toEqual({ light: '#L', dark: '#L' });
    pinDynamicColors(null);
    setDarkRefreshColors(false);
    expect(halves(c)).toEqual({ light: '#L', dark: '#D' });
  });
});
