// Marks the main app's Swift code with the LOCK_CARD_APP compilation condition. The lock-screen card's ✓ App Intent
// (targets/live-activity/_shared/LogSetIntent.swift) is compiled into both the app and the widget extension; only the
// app's copy may call the LockCard module (the extension can't link it), so the intent checks `#if LOCK_CARD_APP`.
const { withXcodeProject } = require('expo/config-plugins');

const FLAG = 'LOCK_CARD_APP';

module.exports = function withLockCardAppFlag(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const productName = cfg.modRequest.projectName;
    const configs = project.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configs)) {
      const settings = configs[key].buildSettings;
      if (!settings || typeof settings !== 'object') continue;
      // The app target's configurations: its product is the app (the widget's is "$(TARGET_NAME)").
      const name = String(settings.PRODUCT_NAME ?? '').replace(/"/g, '');
      if (name !== productName) continue;
      const current = String(settings.SWIFT_ACTIVE_COMPILATION_CONDITIONS ?? '$(inherited)').replace(/"/g, '');
      if (current.split(/\s+/).includes(FLAG)) continue;
      settings.SWIFT_ACTIVE_COMPILATION_CONDITIONS = `"${current} ${FLAG}"`;
    }
    return cfg;
  });
};
