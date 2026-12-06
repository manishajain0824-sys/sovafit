// Guard: a screen that reads only the weight unit (useUnits) must not word distances, or a pound lifter who chose km
// would see miles again (the shared helpers still accept a bare 'kg' / 'lb' and then use the old kg -> km, lb -> mi
// rule). Screens that show distances use useUnitPrefs. Static check of the source, like storage-keys.test.ts.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/** The @caltracker/shared helpers that can show a distance (they take UnitsLike). */
const DISTANCE_HELPERS = [
  'formatDistance',
  'distanceUnitFor',
  'setColumns',
  'stepSetValue',
  'formatResult',
  'formatLogSetTarget',
  'formatLastResult',
  'planSummary',
  'coachLine',
  'exerciseSummaryLine',
  'workoutSummaryRows',
  'blockCollapsedSummary',
  'exerciseCollapsedLine',
  'formatSetTarget',
  'formatSetsSummary',
  'setLineParts',
  'liveSetLine',
  'tickNote',
  'substituteOptionLine',
  'workoutPreview',
  'fromMeters',
  'toMeters',
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('distance units', () => {
  it('no screen that reads only useUnits() words a distance', () => {
    const offenders = sourceFiles(SRC)
      .filter((path) => !path.endsWith('use-units.ts'))
      .filter((path) => {
        const text = readFileSync(path, 'utf8');
        return /\buseUnits\(\)/.test(text) && DISTANCE_HELPERS.some((name) => new RegExp(`\\b${name}\\(`).test(text));
      })
      .map((path) => relative(SRC, path));
    expect(offenders, 'Use useUnitPrefs() where distances are shown').toEqual([]);
  });
});
