import ExpoModulesCore

/**
 * JS side: src/lib/lock-card-native.ts. Starts, updates and ends the lock-screen workout card and hands the app the
 * ✓ taps queued on it ("onTick" fires when one arrives while the app runs).
 */
public class LockCardModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("LockCard")

    Events("onTick")

    Function("isSupported") { () -> Bool in
      LockCardCenter.isSupported
    }

    Function("isEnabled") { () -> Bool in
      LockCardCenter.isEnabled
    }

    Function("hasButtons") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    AsyncFunction("show") { (planJSON: String) in
      await LockCardCenter.show(planJSON: planJSON)
    }

    AsyncFunction("end") {
      await LockCardCenter.end()
    }

    Function("pendingTicks") { () -> String in
      LockCardCenter.ticksJSON()
    }

    Function("clearTicks") { (ids: [String]) in
      LockCardCenter.clearTicks(ids: ids)
    }

    OnStartObserving { [weak self] in
      self?.observer = NotificationCenter.default.addObserver(forName: lockCardTickNotification, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onTick", [:])
      }
    }

    OnStopObserving {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }
  }
}
