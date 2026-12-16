import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROGRESS_PHOTOS_ENABLED } from './progress-photos-flag';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('progress photos flag', () => {
  it('is off by default', () => {
    expect(PROGRESS_PHOTOS_ENABLED).toBe(false);
  });

  it('gates the Progress tab photos card', () => {
    expect(read('app/(app)/(tabs)/progress.tsx')).toMatch(/PROGRESS_PHOTOS_ENABLED \? <ProgressPhotosCard \/>/);
  });

  it('redirects out of the photos route (and its deep link) when off', () => {
    expect(read('app/(app)/progress-detail/photos.tsx')).toMatch(/if \(!PROGRESS_PHOTOS_ENABLED\) return <Redirect/);
  });

  it('hides the paused-screen photos row and makes no photos call when off', () => {
    const src = read('components/paused-gate.tsx');
    expect(src).toMatch(/if \(!PROGRESS_PHOTOS_ENABLED \|\| !workspaceId \|\| !userId\) return;/);
    expect(src.indexOf('PROGRESS_PHOTOS_ENABLED ||')).toBeLessThan(src.indexOf('hasProgressPhotos(workspaceId)'));
  });

  it('has no other caller of the photos card or route', () => {
    const out = execSync(`grep -rlE "progress-detail/photos|photos-card|ProgressPhotosCard" ${join(__dirname, '..')}`).toString().split('\n').filter(Boolean).map((f) => f.replace(join(__dirname, '..') + '/', '')).sort();
    expect(out).toEqual(['app/(app)/(tabs)/progress.tsx', 'components/progress/photos-card.tsx', 'lib/progress-photos-flag.test.ts', 'lib/progress-photos-flag.ts']);
  });
});
