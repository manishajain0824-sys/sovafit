// The card's ✓ (iOS 17+). Linked into both the app and the widget extension (apple-targets "_shared"): the widget
// draws the button, and iOS runs perform() in the app's process, where LockCardCenter (the LockCard module) queues
// the tick and moves the card on. The app applies queued ticks like its own ✓ and uploads them (offline too).
// No rest timer: the card goes straight to the next set.
import AppIntents
import Foundation
#if LOCK_CARD_APP
internal import LockCard
#endif

@available(iOS 17.0, *)
struct LogSetIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Log set"
  static var description = IntentDescription("Logs the set shown on the lock screen with its planned numbers.")
  static var isDiscoverable: Bool = false

  @Parameter(title: "Set")
  var setId: String

  init() {
    setId = ""
  }

  init(setId: String) {
    self.setId = setId
  }

  func perform() async throws -> some IntentResult {
    #if LOCK_CARD_APP
    await LockCardCenter.tick(setId: setId)
    #endif
    return .result()
  }
}
