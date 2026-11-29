/* global module */
// The runtime version is this fingerprint (app.config.ts, docs/runbooks/ota-updates.md). Expo already hashes native
// packages, local modules, config plugins and the app config. The lock-screen widget's Swift code and Info.plist
// (targets/, built into the app by @bacons/apple-targets) are native too, so a change there also needs a new build.
// Expo's "balanced" skips, plus all package.json scripts: they never reach the app, and hashing them would cut every
// build off from updates whenever a script is added (setting sourceSkips replaces the preset's, so they are listed).
/** @type {import('expo/fingerprint').Config} */
const config = {
  sourceSkips: [
    'PackageJsonAndroidAndIosScriptsIfNotContainRun',
    'PackageJsonScriptsAll',
    'ExpoConfigVersions',
    'ExpoConfigRuntimeVersionIfString',
    'EasJson',
    'Easignore',
    'AutolinkingConfigPaths',
  ],
  extraSources: [{ type: 'dir', filePath: 'targets', reasons: ['lock-screen widget (native)'] }],
};

module.exports = config;
