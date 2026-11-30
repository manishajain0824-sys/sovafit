import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { NEXT_HISTORY_KEYS } from './history-layers';

// history-layers writes a pop-up's ?sheet= with Next's own history state, so Next's history patch passes it straight
// through instead of taking it for a navigation. Those keys are internal to Next: read them from the installed copy,
// so an upgrade that renames them fails here instead of quietly bringing back the lost-save race.
it('the history state keys history-layers copies are the ones the installed Next.js copies and checks', () => {
  const require = createRequire(import.meta.url);
  const source = readFileSync(require.resolve('next/dist/client/components/app-router.js'), 'utf8');
  const copy = /function copyNextJsInternalHistoryState\(data\) \{([\s\S]*?)\n\}/.exec(source)?.[1];
  expect(copy, 'copyNextJsInternalHistoryState not found in next/dist/client/components/app-router.js').toBeDefined();
  for (const key of NEXT_HISTORY_KEYS) expect(copy).toContain(`currentState?.${key}`);
  // Its pushState and replaceState patches pass a write carrying __NA straight through (no "restore").
  expect(source).toMatch(/if \(data\?\.__NA \|\| data\?\._N\) \{\s*return originalPushState\(data, _unused, url\);/);
  expect(source).toMatch(/if \(data\?\.__NA \|\| data\?\._N\) \{\s*return originalReplaceState\(data, _unused, url\);/);
});
