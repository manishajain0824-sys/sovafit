import { describe, expect, it } from 'vitest';
// CommonJS config plugin, run at prebuild (docs/runbooks/ota-updates.md).
import { updateChannel } from '../../plugins/with-update-channel.js';

describe('updateChannel (the EAS Update channel a build asks for)', () => {
  it('is production only when the TestFlight script asks for it', () => {
    expect(updateChannel({ SOVAFIT_UPDATE_CHANNEL: 'production' })).toBe('production');
    expect(updateChannel({ SOVAFIT_UPDATE_CHANNEL: ' production ' })).toBe('production');
  });

  it('is staging otherwise', () => {
    expect(updateChannel({})).toBe('staging');
    expect(updateChannel({ SOVAFIT_UPDATE_CHANNEL: 'staging' })).toBe('staging');
    expect(updateChannel({ SOVAFIT_UPDATE_CHANNEL: 'Production' })).toBe('staging');
    expect(updateChannel({ SOVAFIT_UPDATE_CHANNEL: 'main' })).toBe('staging');
  });
});
