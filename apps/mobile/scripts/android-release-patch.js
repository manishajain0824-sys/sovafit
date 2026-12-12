/* global process, console */
// Run by .github/workflows/android-play.yml in the CI checkout only. It makes the Android build a Play release build
// WITHOUT changing the committed app.json or the config plugins, so the iOS fingerprint stays as it is
// (docs/runbooks/android-cloud-build.md). Two steps:
// 0. `app-json` (BEFORE prebuild): sets android.package and android.versionCode in the CI copy of app.json. The
//    versionCode must be at least ios.buildNumber (build numbers stay in lockstep, plan constraint 8).
// Then, AFTER `expo prebuild --platform android`:
// 1. Release signing: Expo's template signs `release` with its public debug keystore. This swaps in an `upload`
//    signing config read from environment variables (SOVAFIT_UPLOAD_STORE_FILE, _STORE_PASSWORD, _KEY_ALIAS,
//    _KEY_PASSWORD), set only on the Gradle step. Nothing is ever signed with the debug key.
// 2. Update channel: app.config.ts says "staging" (so both platforms share one fingerprint); the manifest is set to
//    SOVAFIT_UPDATE_CHANNEL, like plugins/with-update-channel.js does for iOS.
// 3. Permissions: the release manifest removes SYSTEM_ALERT_WINDOW, DUMP and USE_FINGERPRINT (tools:node="remove", so
//    the manifest merger also drops them when a library asks for them; USE_BIOMETRIC replaces USE_FINGERPRINT), and
//    keeps WRITE_EXTERNAL_STORAGE only up to Android 9 (maxSdkVersion 28, tools:node="replace"): "Save image" needs it
//    there, newer Android saves through MediaStore without it. INTERNET, CAMERA, POST_NOTIFICATIONS, VIBRATE,
//    USE_BIOMETRIC and the rest stay.
// 4. Checks: versionCode and applicationId are what the workflow was asked for, and the release manifest does not
//    allow cleartext traffic and has every permission in (3) removed or capped.
// Usage: node scripts/android-release-patch.js app-json <app.json> <versionCode> <applicationId>
//        node scripts/android-release-patch.js android <android dir> <versionCode> <applicationId>
// Every function is pure (text in, text out) and unit tested in src/lib/android-release-patch.test.ts.
const fs = require('fs');
const path = require('path');

const RELEASE_SIGNING = `        upload {
            def storeFilePath = System.getenv('SOVAFIT_UPLOAD_STORE_FILE')
            if (storeFilePath) {
                storeFile file(storeFilePath)
                storePassword System.getenv('SOVAFIT_UPLOAD_STORE_PASSWORD')
                keyAlias System.getenv('SOVAFIT_UPLOAD_KEY_ALIAS')
                keyPassword System.getenv('SOVAFIT_UPLOAD_KEY_PASSWORD')
            }
        }
`;

/**
 * Gradle text with the release build type signed by the `upload` config. Throws when the template changed shape.
 * @param {string} gradle
 * @returns {string}
 */
function patchBuildGradle(gradle) {
  if (gradle.includes('signingConfigs.upload')) return gradle; // already patched
  const debugBlock = /(signingConfigs \{\s*debug \{[\s\S]*?\n {8}\}\n)( {4}\})/;
  if (!debugBlock.test(gradle)) throw new Error('android-release-patch: signingConfigs block not found in app/build.gradle');
  let out = gradle.replace(debugBlock, `$1${RELEASE_SIGNING}$2`);
  const releaseType = /( {8}release \{\n(?: {12}\/\/.*\n)*?) {12}signingConfig signingConfigs\.debug\n/;
  if (!releaseType.test(out)) throw new Error('android-release-patch: release buildType signing line not found in app/build.gradle');
  out = out.replace(releaseType, '$1            signingConfig signingConfigs.upload\n');
  return out;
}

/**
 * The versionCode / applicationId a build.gradle declares.
 * @param {string} gradle
 * @returns {{ versionCode: string | null, applicationId: string | null }}
 */
function readVersioning(gradle) {
  const code = /^\s*versionCode\s+(\d+)\s*$/m.exec(gradle);
  const id = /^\s*applicationId\s+['"]([^'"]+)['"]/m.exec(gradle);
  return { versionCode: code ? code[1] : null, applicationId: id ? id[1] : null };
}

/**
 * app.json text with android.package and android.versionCode set (CI copy only).
 * @param {string} text
 * @param {string} versionCode digits
 * @param {string} applicationId
 * @returns {string}
 */
function patchAppJson(text, versionCode, applicationId) {
  if (!/^[1-9]\d{0,9}$/.test(versionCode)) throw new Error(`android-release-patch: versionCode must be a positive number (it is ${versionCode})`);
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(applicationId)) throw new Error(`android-release-patch: bad application id ${applicationId}`);
  /** @type {{ expo: { ios?: { buildNumber?: string }, android?: Record<string, unknown> } }} */
  const json = JSON.parse(text);
  const ios = Number(json.expo.ios?.buildNumber);
  if (!Number.isInteger(ios)) throw new Error('android-release-patch: ios.buildNumber missing from app.json');
  if (Number(versionCode) < ios) throw new Error(`android-release-patch: versionCode ${versionCode} is below ios.buildNumber ${ios}; build numbers stay in lockstep.`);
  json.expo.android = { ...json.expo.android, package: applicationId, versionCode: Number(versionCode) };
  return `${JSON.stringify(json, null, 2)}\n`;
}

const CHANNELS = new Set(['production', 'staging']);

/**
 * Manifest text with the update channel header set. Throws when the meta-data is missing.
 * @param {string} xml
 * @param {string} channel
 * @returns {string}
 */
function patchManifestChannel(xml, channel) {
  if (!CHANNELS.has(channel)) throw new Error(`android-release-patch: channel must be production or staging (it is ${channel})`);
  const re = /(<meta-data android:name="expo\.modules\.updates\.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY" android:value=")[^"]*(")/;
  if (!re.test(xml)) throw new Error('android-release-patch: update request-headers meta-data not found in AndroidManifest.xml');
  return xml.replace(re, `$1{&quot;expo-channel-name&quot;:&quot;${channel}&quot;}$2`);
}

/**
 * The update channel a manifest asks for, or null.
 * @param {string} xml
 * @returns {string | null}
 */
function channelFromAndroidManifest(xml) {
  const m = /UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY" android:value="[^"]*expo-channel-name(?:&quot;|")\s*:\s*(?:&quot;|")([^&"]*)/.exec(xml);
  return m ? m[1] : null;
}

/** Permissions a release build must not ask for (removed from the merged manifest too). */
const REMOVED_PERMISSIONS = ['SYSTEM_ALERT_WINDOW', 'DUMP', 'USE_FINGERPRINT'];
/** Permissions kept only up to an API level (Save image on Android 7–9 needs WRITE_EXTERNAL_STORAGE). */
const CAPPED_PERMISSIONS = { WRITE_EXTERNAL_STORAGE: 28 };
const TOOLS_NS = 'xmlns:tools="http://schemas.android.com/tools"';

/**
 * A pattern for every <uses-permission> tag naming android.permission.<name> (with the spaces before and the line
 * break after, so removing it leaves no blank line).
 * @param {string} name
 * @returns {RegExp}
 */
function permissionTag(name) {
  return new RegExp(`[ \\t]*<uses-permission\\b[^>]*android:name="android\\.permission\\.${name}"[^>]*/?>[ \\t]*\\n?`, 'g');
}

/**
 * Every <uses-permission> tag naming android.permission.<name>.
 * @param {string} xml
 * @param {string} name
 * @returns {string[]}
 */
function permissionTags(xml, name) {
  return xml.match(permissionTag(name)) ?? [];
}

/**
 * Manifest text with each REMOVED_PERMISSIONS entry replaced by a tools:node="remove" marker and each
 * CAPPED_PERMISSIONS entry by a maxSdkVersion declaration with tools:node="replace" (and the tools namespace
 * declared), so no library can add them back uncapped in the merged release manifest. Idempotent.
 * @param {string} xml
 * @returns {string}
 */
function patchManifestPermissions(xml) {
  const open = /<manifest\b[^>]*>/.exec(xml);
  if (!open) throw new Error('android-release-patch: <manifest> tag not found in AndroidManifest.xml');
  let out = xml;
  if (!open[0].includes('xmlns:tools=')) out = out.replace(open[0], open[0].replace(/<manifest\b/, `<manifest ${TOOLS_NS}`));
  for (const name of [...REMOVED_PERMISSIONS, ...Object.keys(CAPPED_PERMISSIONS)]) out = out.replace(permissionTag(name), '');
  const markers =
    REMOVED_PERMISSIONS.map((n) => `  <uses-permission android:name="android.permission.${n}" tools:node="remove"/>\n`).join('') +
    Object.entries(CAPPED_PERMISSIONS)
      .map(([n, max]) => `  <uses-permission android:name="android.permission.${n}" android:maxSdkVersion="${max}" tools:node="replace"/>\n`)
      .join('');
  return out.replace(/(<manifest\b[^>]*>\n?)/, (m) => `${m.endsWith('\n') ? m : `${m}\n`}${markers}`);
}

/**
 * What is wrong with the manifest of a release build; empty when fine.
 * @param {string} xml
 * @returns {string[]}
 */
function manifestProblems(xml) {
  const problems = [];
  if (/usesCleartextTraffic="true"/.test(xml)) problems.push('The release manifest allows cleartext traffic.');
  for (const name of REMOVED_PERMISSIONS) {
    const tags = permissionTags(xml, name);
    if (tags.length !== 1 || !tags[0].includes('tools:node="remove"')) problems.push(`The release manifest does not remove ${name}.`);
  }
  for (const [name, max] of Object.entries(CAPPED_PERMISSIONS)) {
    const tags = permissionTags(xml, name);
    if (tags.length !== 1 || !tags[0].includes(`android:maxSdkVersion="${max}"`) || !tags[0].includes('tools:node="replace"')) {
      problems.push(`The release manifest does not cap ${name} at API ${max}.`);
    }
  }
  return problems;
}

module.exports = {
  patchAppJson,
  patchBuildGradle,
  readVersioning,
  patchManifestChannel,
  patchManifestPermissions,
  channelFromAndroidManifest,
  manifestProblems,
  REMOVED_PERMISSIONS,
  CAPPED_PERMISSIONS,
};

if (require.main === module) {
  const [mode, target, versionCode, applicationId] = process.argv.slice(2);
  if ((mode !== 'app-json' && mode !== 'android') || !target || !/^\d+$/.test(versionCode ?? '') || !applicationId) {
    console.error('usage: node scripts/android-release-patch.js <app-json|android> <app.json | android dir> <versionCode> <applicationId>');
    process.exit(2);
  }
  try {
    if (mode === 'app-json') {
      fs.writeFileSync(target, patchAppJson(fs.readFileSync(target, 'utf8'), versionCode, applicationId));
      console.log(`app.json (CI copy): android.package ${applicationId}, versionCode ${versionCode}.`);
      process.exit(0);
    }
    const gradlePath = path.join(target, 'app', 'build.gradle');
    const manifestPath = path.join(target, 'app', 'src', 'main', 'AndroidManifest.xml');
    const patched = patchBuildGradle(fs.readFileSync(gradlePath, 'utf8'));
    const v = readVersioning(patched);
    if (v.versionCode !== versionCode) throw new Error(`build.gradle versionCode is ${v.versionCode}, the build was asked for ${versionCode}.`);
    if (v.applicationId !== applicationId) throw new Error(`build.gradle applicationId is ${v.applicationId}, expected ${applicationId}.`);
    fs.writeFileSync(gradlePath, patched);
    const channel = process.env.SOVAFIT_UPDATE_CHANNEL || 'staging';
    const manifest = patchManifestPermissions(patchManifestChannel(fs.readFileSync(manifestPath, 'utf8'), channel));
    const problems = manifestProblems(manifest);
    if (problems.length) throw new Error(problems.join(' '));
    fs.writeFileSync(manifestPath, manifest);
    console.log(`Android release patch OK: ${applicationId} versionCode ${versionCode}, upload signing, update channel ${channel}, removed ${REMOVED_PERMISSIONS.join(', ')}, capped ${Object.keys(CAPPED_PERMISSIONS).join(', ')}.`);
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
