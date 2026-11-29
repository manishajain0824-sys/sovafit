/* global module */
// The runtime version is this fingerprint (app.config.ts, docs/runbooks/ota-updates.md). Expo already hashes native
// packages, local modules, config plugins and the app config. The lock-screen widget's Swift code and Info.plist
// (targets/, built into the app by @bacons/apple-targets) are native too, so a change there also needs a new build.
/** @type {import('expo/fingerprint').Config} */
const config = {
  extraSources: [{ type: 'dir', filePath: 'targets', reasons: ['lock-screen widget (native)'] }],
};

module.exports = config;
