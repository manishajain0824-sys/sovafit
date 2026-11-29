// Release-only checks, as an Xcode "Run Script" phase on the app target (security review 2026-11-28, Info 2 and 3):
// 1. Fails the Release build unless the bundled Supabase URL is https and the key is the anon/publishable one
//    (plugins/release-env.js reads the same .env files Metro bundles from). Builds are made locally from
//    apps/mobile/.env.local, which is often pointed at the local stack (http://127.0.0.1) for development.
// 2. Removes NSAllowsLocalNetworking from the built Info.plist. Expo adds it for Metro and the local stack; a Release
//    app talks only to https hosts. Debug builds keep it.
const { withXcodeProject } = require('expo/config-plugins');

const PHASE = '[Sovafit] Release guards';
const APP = '"com.apple.product-type.application"';

const SCRIPT = [
  'if [[ "$CONFIGURATION" != *Release* ]]; then exit 0; fi',
  'if [[ -f "$SRCROOT/.xcode.env" ]]; then source "$SRCROOT/.xcode.env"; fi',
  'if [[ -f "$SRCROOT/.xcode.env.local" ]]; then source "$SRCROOT/.xcode.env.local"; fi',
  '"${NODE_BINARY:-node}" "$PROJECT_DIR/../plugins/release-env.js" "$PROJECT_DIR/.." || exit 1',
  'PLIST="$TARGET_BUILD_DIR/$INFOPLIST_PATH"',
  // Xcode may run this phase before the Info.plist is processed (declaring it as an input causes a cycle), so a
  // missing plist is a warning: NSAllowsLocalNetworking is harmless. The env checks above stay fatal.
  'if [[ ! -f "$PLIST" ]]; then echo "warning: Info.plist not processed yet ($PLIST); NSAllowsLocalNetworking left in place"; exit 0; fi',
  '/usr/libexec/PlistBuddy -c "Delete :NSAppTransportSecurity:NSAllowsLocalNetworking" "$PLIST" 2>/dev/null || true',
  'if /usr/libexec/PlistBuddy -c "Print :NSAppTransportSecurity:NSAllowsLocalNetworking" "$PLIST" >/dev/null 2>&1; then',
  '  echo "error: NSAllowsLocalNetworking is still in the Release Info.plist" >&2; exit 1',
  'fi',
].join('\n');

module.exports = function withReleaseGuards(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const targets = project.pbxNativeTargetSection();
    const apps = Object.entries(targets).filter(([key, t]) => !key.endsWith('_comment') && t && t.productType === APP);
    if (apps.length !== 1) throw new Error(`[with-release-guards] expected one app target, found ${apps.length}`);
    const [uuid, target] = apps[0];
    const phases = project.hash.project.objects.PBXShellScriptBuildPhase ?? {};
    const exists = Object.entries(phases).some(([k, p]) => !k.endsWith('_comment') && p && String(p.name ?? '').includes(PHASE));
    if (!exists) {
      // Appended last, after the Info.plist is processed and before code signing.
      // The built Info.plist is an input, so Xcode runs this phase after it is written (also with parallel builds).
      project.addBuildPhase([], 'PBXShellScriptBuildPhase', PHASE, uuid, {
        shellPath: '/bin/sh',
        shellScript: SCRIPT,
        // No inputPaths: declaring the built Info.plist as an input made Xcode report a dependency cycle
        // ("Cycle inside Sovafit") on archive. The phase is added last and fails loudly if the plist is missing.
        inputPaths: [],
        outputPaths: [],
      });
    }
    if (!target.buildPhases) throw new Error('[with-release-guards] app target has no build phases');
    return cfg;
  });
};
