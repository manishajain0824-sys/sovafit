// The lock-screen workout card (iOS Live Activity + Dynamic Island). Built by @bacons/apple-targets on prebuild.
// The card's data model is the app module's file (LockCardModels.swift is a link to it), and the ✓ button's App
// Intent is in _shared (linked into the app too, so the tap runs in the app's process).
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: 'widget',
  name: 'LockCardWidget',
  displayName: 'CalTracker',
  bundleIdentifier: '.LockCard',
  // Live Activities with ActivityContent need iOS 16.2; the ✓ button needs iOS 17 (checked in code).
  deploymentTarget: '16.2',
  frameworks: ['SwiftUI', 'WidgetKit', 'ActivityKit', 'AppIntents'],
  images: {
    mark: '../../assets/images/logo-mark@3x.png',
  },
  // No entitlements: only the app's process keeps the card's state (the ✓ App Intent runs in the app), so no App Group.
  entitlements: {},
});
