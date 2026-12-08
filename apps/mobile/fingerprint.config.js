/* global module */
// The runtime version is this fingerprint (app.config.ts, docs/runbooks/ota-updates.md). Expo already hashes native
// packages, local modules, config plugins and the app config. The lock-screen widget's Swift code and Info.plist
// (targets/, built into the app by @bacons/apple-targets) are native too, so a change there also needs a new build.
// Expo's "balanced" skips, plus all package.json scripts: they never reach the app, and hashing them would cut every
// build off from updates whenever a script is added (setting sourceSkips replaces the preset's, so they are listed).

/**
 * The app config is hashed as one JSON string (sorted keys) for both platforms, so an Android-only key would still
 * change the iPhone fingerprint and cut every iPhone build off from updates. `android.intentFilters` (the invite App
 * Links, app.config.ts) is left out of the hash: no JavaScript depends on it, so an update reaching a build without the
 * filters only means invite links open in Chrome there, as before. Changing the filters still needs a new Android build
 * to take effect. Everything else in the config is hashed exactly as before.
 * @param {{ type: string; id?: string }} source
 * @param {Buffer | string | null} chunk
 */
function skipAndroidIntentFilters(source, chunk) {
  if (source.type !== 'contents' || source.id !== 'expoConfig' || typeof chunk !== 'string') return chunk;
  const expoConfig = JSON.parse(chunk);
  if (!expoConfig.android || !('intentFilters' in expoConfig.android)) return chunk;
  delete expoConfig.android.intentFilters;
  return JSON.stringify(expoConfig);
}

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
  // Written by prebuild (git-ignored) from images the app config already names, so they are hashed there. Hashing
  // the generated copies would give a fresh checkout and a prebuilt one different fingerprints.
  ignorePaths: ['targets/*/Assets.xcassets/**'],
  fileHookTransform: skipAndroidIntentFilters,
};

module.exports = config;
module.exports.skipAndroidIntentFilters = skipAndroidIntentFilters;
