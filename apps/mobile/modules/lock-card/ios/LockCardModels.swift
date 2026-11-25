// The lock-screen workout card's data, shared by the app (this module) and the widget extension
// (targets/live-activity links this same file). ActivityKit matches the two copies by type name, so the name and
// the fields must stay exactly the same in both: edit this one file only.
//
// Everything on the card is worked out in TypeScript (src/lib/lock-card-model.ts); Swift only draws these strings.
import Foundation

#if canImport(ActivityKit)
import ActivityKit

@available(iOS 16.1, *)
public struct LockCardAttributes: ActivityAttributes {
  public typealias ContentState = LockCardState
  /** The workout log the card belongs to. */
  public var logId: String

  public init(logId: String) {
    self.logId = logId
  }
}
#endif

/** One card as drawn: a set to do ("step") or "All sets done" ("done"). */
public struct LockCardState: Codable, Hashable {
  /** "step" or "done". */
  public var mode: String
  /** The set ✓ logs (step with action "tick"). */
  public var setId: String?
  /** "tick" (✓), "choose" / "open" (opens the app on the set), "finish" (opens the finish screen). */
  public var action: String
  /** "Done", "Choose in app", "Enter in app", "Finish". */
  public var actionLabel: String
  /** Where a tap on the card goes (caltracker://log/<id>?set=<setId>). */
  public var url: String
  public var workout: String
  /** "Exercise 3 of 6", "Superset A · Round 2 of 3"; on the done card, "Upper body A · 6 of 6 exercises". */
  public var header: String
  /** "A1" in a superset. */
  public var tag: String?
  /** The exercise; on the done card, "All sets done". */
  public var exercise: String
  /** "Set 2 of 4". */
  public var setLine: String?
  /** ["45 lb", "×", "10"]: "×" and "·" are drawn muted. */
  public var amount: [String]
  /** The progress bar: "done", "current", "todo". */
  public var segments: [String]
  public var nextPrefix: String?
  public var nextTag: String?
  public var nextText: String?
  /** The Dynamic Island pill: "RDL · 2/4" and "45 × 10". */
  public var compactLeading: String
  public var compactTrailing: String
  /** False on iOS 16 (no buttons on Live Activities there): the card only opens the app. */
  public var buttons: Bool

  public init(
    mode: String, setId: String?, action: String, actionLabel: String, url: String, workout: String, header: String,
    tag: String?, exercise: String, setLine: String?, amount: [String], segments: [String], nextPrefix: String?,
    nextTag: String?, nextText: String?, compactLeading: String, compactTrailing: String, buttons: Bool
  ) {
    self.mode = mode
    self.setId = setId
    self.action = action
    self.actionLabel = actionLabel
    self.url = url
    self.workout = workout
    self.header = header
    self.tag = tag
    self.exercise = exercise
    self.setLine = setLine
    self.amount = amount
    self.segments = segments
    self.nextPrefix = nextPrefix
    self.nextTag = nextTag
    self.nextText = nextText
    self.compactLeading = compactLeading
    self.compactTrailing = compactTrailing
    self.buttons = buttons
  }
}
