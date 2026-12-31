import { describe, expect, it } from 'vitest';

type Source = { type: string; id?: string };
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the CommonJS fingerprint config holds the hook
const config = require('../../fingerprint.config.js') as {
  ignorePaths: string[];
  fileHookTransform: (source: Source, chunk: string | null) => string | null;
};

// google-services.json exists only in the Play build workflow (from a secret). If it were hashed, the Play build
// would have a runtime version that neither the workflow's summary nor publish-update.sh on the Mac can compute, so
// no Android over-the-air update could ever reach it.
describe('fingerprint: google-services.json does not change the runtime version', () => {
  it('leaves the file out of the hashed sources', () => {
    expect(config.ignorePaths).toContain('google-services.json');
  });

  it('hashes the app config exactly as it would be without android.googleServicesFile', () => {
    const without = { android: { package: 'x' }, name: 'n' };
    const withFile = { android: { package: 'x', googleServicesFile: './google-services.json' }, name: 'n' };
    expect(config.fileHookTransform({ type: 'contents', id: 'expoConfig' }, JSON.stringify(withFile))).toBe(JSON.stringify(without));
  });
});
