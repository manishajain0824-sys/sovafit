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

/**
 * The app config is hashed as one JSON string for both platforms, so an Android-only plugin would still change the
 * iPhone fingerprint and cut every iPhone build off from updates. `./plugins/with-health-connect` (Health Connect,
 * Android only: it adds Android manifest entries, a gradle property and an Android activity, and nothing to the iOS
 * project) is left out of the config's hash, and its file out of the plugin sources (ignorePaths below). This is safe
 * because no JavaScript depends on it being built in: on iOS the app never loads Health Connect, and on Android
 * src/lib/health-connect.ts checks the native module is really there and otherwise hides the Health Connect rows.
 * Changing the plugin still needs a new Android build to take effect.
 * @param {{ type: string; id?: string }} source
 * @param {Buffer | string | null} chunk
 */
function skipAndroidOnlyPlugins(source, chunk) {
  if (source.type !== 'contents' || source.id !== 'expoConfig' || typeof chunk !== 'string') return chunk;
  const expoConfig = JSON.parse(chunk);
  if (!Array.isArray(expoConfig.plugins) || !expoConfig.plugins.includes(HEALTH_CONNECT_PLUGIN)) return chunk;
  expoConfig.plugins = expoConfig.plugins.filter((p) => p !== HEALTH_CONNECT_PLUGIN);
  return JSON.stringify(expoConfig);
}
const HEALTH_CONNECT_PLUGIN = './plugins/with-health-connect';

/**
 * `google-services.json` (Firebase, Android push) is not in git: only the Play build workflow has it, written from a
 * secret. Hashed, it gave the Play build a runtime version that neither the workflow's summary (resolved before the
 * file is written) nor publish-update.sh on the Mac (no file) could compute, so no update could reach it. It is left
 * out of the config's hash, and the file out of the sources (ignorePaths below). No JavaScript depends on its
 * contents; changing or adding it still needs a new Android build to take effect.
 * @param {{ type: string; id?: string }} source
 * @param {Buffer | string | null} chunk
 */
function skipGoogleServicesFile(source, chunk) {
  if (source.type !== 'contents' || source.id !== 'expoConfig' || typeof chunk !== 'string') return chunk;
  const expoConfig = JSON.parse(chunk);
  if (!expoConfig.android || !('googleServicesFile' in expoConfig.android)) return chunk;
  delete expoConfig.android.googleServicesFile;
  return JSON.stringify(expoConfig);
}

/** The Android-only exclusions, in turn. */
function skipAndroidOnly(source, chunk) {
  return skipGoogleServicesFile(source, skipAndroidOnlyPlugins(source, skipAndroidIntentFilters(source, chunk)));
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
  // with-health-connect.js: Android only, see skipAndroidOnlyPlugins.
  ignorePaths: ['targets/*/Assets.xcassets/**', 'plugins/with-health-connect.js', 'google-services.json'],
  fileHookTransform: skipAndroidOnly,
};

module.exports = config;
module.exports.skipAndroidIntentFilters = skipAndroidIntentFilters;
module.exports.skipAndroidOnlyPlugins = skipAndroidOnlyPlugins;
module.exports.skipGoogleServicesFile = skipGoogleServicesFile;
