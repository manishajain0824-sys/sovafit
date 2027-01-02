import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sheetEdges } from './sheet-edges';

describe('sheetEdges', () => {
  it('keeps iPhone as it was: a page sheet already starts under the status bar', () => {
    expect(sheetEdges('ios')).toEqual(['left', 'right', 'bottom']);
  });

  it('adds the top on Android, where a modal is the full screen', () => {
    expect(sheetEdges('android')).toEqual(['top', 'left', 'right', 'bottom']);
  });
});

// Every modal route that frames itself with SafeAreaView (not <Screen>, which always keeps the top) must use sheetEdges.
describe('modal routes with their own SafeAreaView', () => {
  const app = join(__dirname, '../../app/(app)');
  const routes = ['_layout.tsx', '(tabs)/(food)/_layout.tsx'].flatMap((layout) => {
    const source = readFileSync(join(app, layout), 'utf8');
    const dir = layout.replace('_layout.tsx', '');
    return [...source.matchAll(/name="([^"]+)" options=\{\{ presentation: 'modal' \}\}/g)].map((m) => `${dir}${m[1]}.tsx`);
  });
  const framed = routes.filter((r) => existsSync(join(app, r)) && readFileSync(join(app, r), 'utf8').includes('<SafeAreaView'));

  it('finds the food sheets', () => {
    expect(framed).toEqual(expect.arrayContaining(['food/add.tsx', 'food/search.tsx', 'food/scan.tsx', 'food/label.tsx']));
  });

  it.each(framed)('%s keeps clear of the Android status bar', (route) => {
    const frames = readFileSync(join(app, route), 'utf8').match(/<SafeAreaView[^>]*>/g) ?? [];
    for (const frame of frames) expect(frame).toContain('edges={sheetEdges(Platform.OS)}');
  });
});
