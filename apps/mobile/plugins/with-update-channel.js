/* global process */
// Sets the EAS Update channel a build asks for (docs/runbooks/ota-updates.md). The app config always says "staging",
// so the runtime fingerprint is the same for staging and production builds of the same code (an update published to
// staging can then be promoted to production as is). At prebuild, SOVAFIT_UPDATE_CHANNEL=production (set by the
// TestFlight script) switches the built Expo.plist to "production". Anything else stays "staging".
const { withExpoPlist } = require('expo/config-plugins');

const CHANNELS = new Set(['production', 'staging']);

/** The channel a build made with this env asks for. */
function updateChannel(env) {
  const wanted = String(env.SOVAFIT_UPDATE_CHANNEL ?? '').trim();
  return CHANNELS.has(wanted) ? wanted : 'staging';
}

function withUpdateChannel(config) {
  return withExpoPlist(config, (cfg) => {
    if (cfg.modResults.EXUpdatesEnabled === false) return cfg;
    const channel = updateChannel(process.env);
    cfg.modResults.EXUpdatesRequestHeaders = { ...(cfg.modResults.EXUpdatesRequestHeaders ?? {}), 'expo-channel-name': channel };
    return cfg;
  });
}

module.exports = withUpdateChannel;
module.exports.updateChannel = updateChannel;
