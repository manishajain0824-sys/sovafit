// The lock-screen card's state on the phone, shared with the ✓ button's App Intent (targets/live-activity/_shared).
//
// The app saves a PLAN (every card from the set to do now to the last, worked out in src/lib/lock-card-model.ts) on
// the phone, and the queue of ✓ taps ("ticks"). The card shows the first step whose set has no queued tick, else
// "All sets done". A ✓ only appends a tick and moves the card on; the app applies the ticks the next time it runs,
// exactly like its own ✓, and uploads them with the usual sync (offline too). No rest timer: the card goes straight to
// the next set.
import Foundation
#if canImport(UIKit)
import UIKit
#endif

#if canImport(ActivityKit)
import ActivityKit
#endif

/** Posted in the app's process after a ✓ on the lock screen, so the running app applies it at once. */
public let lockCardTickNotification = Notification.Name("app.caltracker.lockcard.tick")

private let planKey = "lockcard.plan"
private let ticksKey = "lockcard.ticks"
/** Sets whose ticks the app has applied (and cleared) since the plan was last replaced: still skipped by the card. */
private let appliedKey = "lockcard.applied"
/** The plan shape this build reads (LOCK_CARD_VERSION in lock-card-model.ts). */
private let planVersion = 1

private let isoFormatter: ISO8601DateFormatter = {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return f
}()

// MARK: - The plan, as the app wrote it (tolerant: unknown or missing fields never crash)

struct PlanValues: Codable {
  var reps: Double?
  var weightKg: Double?
  var durationS: Double?
  var distanceM: Double?
}

struct PlanNext: Codable {
  var prefix: String?
  var tag: String?
  var text: String?
}

struct PlanStep: Codable {
  var setId: String?
  var action: String?
  var actionLabel: String?
  var url: String?
  var workout: String?
  var header: String?
  var tag: String?
  var exercise: String?
  var setLine: String?
  var amount: [String]?
  var segments: [String]?
  var next: PlanNext?
  var compactLeading: String?
  var compactTrailing: String?
  var values: PlanValues?
}

struct PlanDone: Codable {
  var title: String?
  var line: String?
  var actionLabel: String?
  var url: String?
  var compactTrailing: String?
}

struct Plan: Codable {
  var v: Int
  var logId: String
  var revision: Int?
  var workout: String?
  var steps: [PlanStep]
  var done: PlanDone?
}

struct Tick: Codable {
  var id: String
  var logId: String
  var setId: String
  var values: PlanValues
  var at: String
}

// MARK: - Store
//
// Only the app's process reads and writes it (the ✓ App Intent runs in the app), so plain UserDefaults is enough: no
// App Group.

enum LockCardStore {
  private static let lock = NSLock()
  private static let defaults = UserDefaults.standard
  /** A tick the app never picked up (deleted workout, another phone) is dropped after a day. */
  private static let maxTickAge: TimeInterval = 24 * 3600

  private static func readPlan() -> Plan? {
    guard let raw = defaults.string(forKey: planKey), let data = raw.data(using: .utf8) else { return nil }
    guard let plan = try? JSONDecoder().decode(Plan.self, from: data), plan.v == planVersion else { return nil }
    return plan
  }

  private static func readTicks() -> [Tick] {
    guard let data = (defaults.string(forKey: ticksKey) ?? "[]").data(using: .utf8) else { return [] }
    return (try? JSONDecoder().decode([Tick].self, from: data)) ?? []
  }

  private static func writeTicks(_ ticks: [Tick]) {
    let cutoff = Date().addingTimeInterval(-maxTickAge)
    let fresh = ticks.filter { (isoFormatter.date(from: $0.at) ?? Date()) > cutoff }
    if let data = try? JSONEncoder().encode(fresh), let json = String(data: data, encoding: .utf8) {
      defaults.set(json, forKey: ticksKey)
    }
  }

  static func plan() -> Plan? {
    lock.lock()
    defer { lock.unlock() }
    return readPlan()
  }

  /**
   * Saves the app's plan, unless it is older than the one saved for the same workout (a redraw the app had queued
   * before ticks were applied must never bring back a set already logged).
   */
  static func savePlan(_ json: String?) {
    lock.lock()
    defer { lock.unlock() }
    guard let json else {
      defaults.removeObject(forKey: planKey)
      defaults.removeObject(forKey: appliedKey)
      return
    }
    if let data = json.data(using: .utf8), let next = try? JSONDecoder().decode(Plan.self, from: data),
       let saved = readPlan(), saved.logId == next.logId, (saved.revision ?? 0) > (next.revision ?? 0) {
      return
    }
    defaults.set(json, forKey: planKey)
    // The new plan was worked out from the log with those ticks in it (or the client un-ticked one in the app).
    defaults.removeObject(forKey: appliedKey)
  }

  private static func readApplied() -> Set<String> {
    Set(defaults.stringArray(forKey: appliedKey) ?? [])
  }

  /** Every set the card must skip: queued ticks and ticks applied since the plan was last replaced. */
  static func skipped(for logId: String) -> Set<String> {
    lock.lock()
    defer { lock.unlock() }
    return skippedLocked(logId)
  }

  private static func skippedLocked(_ logId: String) -> Set<String> {
    Set(readTicks().filter { $0.logId == logId }.map { $0.setId }).union(readApplied())
  }

  static func ticksJSON() -> String {
    lock.lock()
    defer { lock.unlock() }
    return defaults.string(forKey: ticksKey) ?? "[]"
  }

  static func ticks() -> [Tick] {
    lock.lock()
    defer { lock.unlock() }
    return readTicks()
  }

  /**
   * ✓ for this set: queued only if it is the card's current set right now (checked and saved under one lock, so two
   * fast taps can't both pass). True when it was queued.
   */
  static func appendIfCurrent(setId: String, at: Date) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard let plan = readPlan() else { return false }
    var all = readTicks()
    guard let step = LockCardLogic.current(plan, skippedLocked(plan.logId)), step.action == "tick", step.setId == setId else { return false }
    all.append(Tick(id: UUID().uuidString, logId: plan.logId, setId: setId, values: step.values ?? PlanValues(), at: isoFormatter.string(from: at)))
    writeTicks(all)
    return true
  }

  /** Drops the ticks the app has applied (by id); their sets stay skipped until the app's next plan replaces this one. */
  static func clear(ids: [String]) {
    lock.lock()
    defer { lock.unlock() }
    let drop = Set(ids)
    let all = readTicks()
    let applied = readApplied().union(all.filter { drop.contains($0.id) }.map { $0.setId })
    defaults.set(Array(applied), forKey: appliedKey)
    writeTicks(all.filter { !drop.contains($0.id) })
  }
}

// MARK: - What the card shows

enum LockCardLogic {
  /** True where Live Activities can have buttons (App Intents on iOS 17). */
  static var buttons: Bool {
    if #available(iOS 17.0, *) { return true }
    return false
  }

  /** The first step whose set isn't skipped (a "choose"/"open" step has no set to tick), else nil (all done). */
  static func current(_ plan: Plan, _ skipped: Set<String>) -> PlanStep? {
    plan.steps.first { step in
      guard let id = step.setId, step.action == "tick" else { return true }
      return !skipped.contains(id)
    }
  }

  static func state(_ plan: Plan, _ skipped: Set<String>) -> LockCardState {
    let workout = plan.workout ?? ""
    if let s = current(plan, skipped) {
      let canTick = s.action == "tick" && buttons
      return LockCardState(
        mode: "step", setId: s.setId, action: s.action ?? "open",
        actionLabel: s.actionLabel ?? "Done", url: s.url ?? "caltracker://log/\(plan.logId)",
        workout: s.workout ?? workout, header: s.header ?? "", tag: s.tag, exercise: s.exercise ?? "",
        setLine: s.setLine, amount: s.amount ?? [], segments: s.segments ?? [], nextPrefix: s.next?.prefix,
        nextTag: s.next?.tag, nextText: s.next?.text, compactLeading: s.compactLeading ?? workout,
        compactTrailing: s.compactTrailing ?? "", buttons: canTick)
    }
    let d = plan.done
    return LockCardState(
      mode: "done", setId: nil, action: "finish", actionLabel: d?.actionLabel ?? "Finish",
      url: d?.url ?? "caltracker://log/\(plan.logId)?finish=1", workout: workout, header: d?.line ?? workout,
      tag: nil, exercise: d?.title ?? "All sets done", setLine: nil, amount: [], segments: [], nextPrefix: nil,
      nextTag: nil, nextText: nil, compactLeading: workout, compactTrailing: d?.compactTrailing ?? "Done",
      buttons: buttons)
  }
}

// MARK: - The Live Activity


/**
 * Runs the card's work one job at a time, in order: a show still waiting on ActivityKit can't be overtaken by an end
 * (which would leave a card for a finished workout), and two shows on a cold start can't both start a card.
 */
private final class SerialJobs: @unchecked Sendable {
  private let lock = NSLock()
  private var tail: Task<Void, Never>?

  /** Chains the job after the last one (synchronous, so the lock is never held across an await). */
  private func enqueue(_ job: @escaping @Sendable () async -> Void) -> Task<Void, Never> {
    lock.lock()
    defer { lock.unlock() }
    let previous = tail
    let task = Task {
      await previous?.value
      await job()
    }
    tail = task
    return task
  }

  func run(_ job: @escaping @Sendable () async -> Void) async {
    await enqueue(job).value
  }
}

private let jobs = SerialJobs()

/** Used by the app's module and by the ✓ App Intent (in the app's process). */
public enum LockCardCenter {
  /** This device can show the card: an iPhone on iOS 16.2 or later (Live Activities don't show on iPad). */
  public static var isSupported: Bool {
    #if canImport(ActivityKit) && canImport(UIKit)
    if #available(iOS 16.2, *) { return UIDevice.current.userInterfaceIdiom == .phone }
    #endif
    return false
  }

  /** True when this iPhone shows Live Activities and the client allows them for CalTracker. */
  public static var isEnabled: Bool {
    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) { return ActivityAuthorizationInfo().areActivitiesEnabled }
    #endif
    return false
  }

  /** Saves the plan and shows its current card: updates the workout's card, or starts it (ending any other). */
  public static func show(planJSON: String) async {
    await jobs.run {
      LockCardStore.savePlan(planJSON)
      await refresh(start: true)
    }
  }

  /** Ends every card at once and forgets the plan (finished, discarded, switched off, signed out). */
  public static func end() async {
    await jobs.run {
      LockCardStore.savePlan(nil)
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        for activity in Activity<LockCardAttributes>.activities {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
      #endif
    }
  }

  public static func ticksJSON() -> String { LockCardStore.ticksJSON() }

  public static func clearTicks(ids: [String]) { LockCardStore.clear(ids: ids) }

  /**
   * ✓ on the lock screen (the App Intent, iOS 17+): queues a tick for this set if it is the card's current set, moves
   * the card on and tells the running app. A tap on an old card (the set was already logged) changes nothing.
   */
  public static func tick(setId: String) async {
    await jobs.run {
      if LockCardStore.appendIfCurrent(setId: setId, at: Date()) {
        NotificationCenter.default.post(name: lockCardTickNotification, object: nil)
      }
      await refresh(start: false)
    }
  }

  /** Draws the current card on the workout's Live Activity (starting it when asked and allowed). Runs inside jobs. */
  private static func refresh(start: Bool) async {
    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) {
      guard let plan = LockCardStore.plan() else { return }
      let state = LockCardLogic.state(plan, LockCardStore.skipped(for: plan.logId))
      let content = ActivityContent(state: state, staleDate: nil)
      var found = false
      for activity in Activity<LockCardAttributes>.activities {
        if activity.attributes.logId == plan.logId, !found {
          found = true
          await activity.update(content)
        } else {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
      guard !found, start, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
      // Still this workout's plan after the awaits above (never start a card for a workout that has just ended).
      guard LockCardStore.plan()?.logId == plan.logId,
            !Activity<LockCardAttributes>.activities.contains(where: { $0.attributes.logId == plan.logId }) else { return }
      _ = try? Activity.request(attributes: LockCardAttributes(logId: plan.logId), content: content, pushType: nil)
    }
    #endif
  }
}
