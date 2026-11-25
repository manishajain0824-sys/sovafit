// Marks the main app's Swift code with the LOCK_CARD_APP compilation condition. The lock-screen card's ✓ App Intent
// (targets/live-activity/_shared/LogSetIntent.swift) is compiled into both the app and the widget extension; only the
// app's copy may call the LockCard module (the extension can't link it), so the intent checks `#if LOCK_CARD_APP`.
// Without the flag the ✓ would build fine and silently do nothing, so prebuild fails if the flag can't be set.
const { withXcodeProject } = require('expo/config-plugins');

const FLAG = 'LOCK_CARD_APP';
const APP = '"com.apple.product-type.application"';

const unquote = (v) => String(v ?? '').replace(/^"|"$/g, '');

module.exports = function withLockCardAppFlag(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const targets = project.pbxNativeTargetSection();
    const lists = project.pbxXCConfigurationList();
    const configs = project.pbxXCBuildConfigurationSection();
    // The app target is the one application product (the widget is an app extension).
    const apps = Object.entries(targets).filter(([key, t]) => !key.endsWith('_comment') && t && t.productType === APP);
    if (apps.length !== 1) throw new Error(`[with-lock-card-app-flag] expected one app target, found ${apps.length}`);
    const list = lists[apps[0][1].buildConfigurationList];
    const ids = (list?.buildConfigurations ?? []).map((c) => c.value);
    let set = 0;
    for (const id of ids) {
      const settings = configs[id]?.buildSettings;
      if (!settings) continue;
      const current = unquote(settings.SWIFT_ACTIVE_COMPILATION_CONDITIONS || '$(inherited)');
      if (!current.split(/\s+/).includes(FLAG)) settings.SWIFT_ACTIVE_COMPILATION_CONDITIONS = `"${current} ${FLAG}"`;
      set += 1;
    }
    if (set === 0) throw new Error(`[with-lock-card-app-flag] could not set ${FLAG} on the app target; the lock-screen ✓ would do nothing`);
    return cfg;
  });
};
