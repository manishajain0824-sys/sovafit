// The lock-screen workout card and its Dynamic Island (approved boards "A · Log a set", "A · Superset" and "Dynamic
// Island + all sets done", 2026-11-24). Draws LockCardState only: every word and number comes from the app.
// No rest timer anywhere: after ✓ the card goes straight to the next set.
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@main
struct LockCardBundle: WidgetBundle {
  var body: some Widget {
    LockCardLiveActivity()
  }
}

// Theme (dark, the mockup's): card #1C1B1A at 94%, text #F3E9DE, muted #A69D94, copper #B8734F / #D49A73,
// divider #49423C, done ✓ #74C98A (successText) on #2F3A33, button glyph #171717.
private enum Palette {
  static let card = Color(red: 0x1C / 255, green: 0x1B / 255, blue: 0x1A / 255)
  static let text = Color(red: 0xF3 / 255, green: 0xE9 / 255, blue: 0xDE / 255)
  static let muted = Color(red: 0xA6 / 255, green: 0x9D / 255, blue: 0x94 / 255)
  static let copper = Color(red: 0xB8 / 255, green: 0x73 / 255, blue: 0x4F / 255)
  static let copperText = Color(red: 0xD4 / 255, green: 0x9A / 255, blue: 0x73 / 255)
  static let divider = Color(red: 0x49 / 255, green: 0x42 / 255, blue: 0x3C / 255)
  static let line = Color(red: 0x85 / 255, green: 0x79 / 255, blue: 0x6F / 255)
  static let success = Color(red: 0x74 / 255, green: 0xC9 / 255, blue: 0x8A / 255)
  static let successBg = Color(red: 0x2F / 255, green: 0x3A / 255, blue: 0x33 / 255)
  static let ink = Color(red: 0x17 / 255, green: 0x17 / 255, blue: 0x17 / 255)
}

/** The app's type, Bricolage Grotesque (bundled in assets/: Medium, Bold, ExtraBold). */
private func brand(_ size: CGFloat, _ weight: Font.Weight) -> Font {
  let name: String
  switch weight {
  case .heavy, .black: name = "BricolageGrotesque-ExtraBold"
  case .bold, .semibold: name = "BricolageGrotesque-Bold"
  default: name = "BricolageGrotesque-Medium"
  }
  return .custom(name, fixedSize: size)
}

struct LockCardLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: LockCardAttributes.self) { context in
      LockCardView(state: context.state, roomy: true)
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 12)
        .activityBackgroundTint(Palette.card.opacity(0.94))
        .activitySystemActionForegroundColor(Palette.text)
        .widgetURL(URL(string: context.state.url))
    } dynamicIsland: { context in
      let s = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Text(s.workout).font(brand(13, .medium)).foregroundColor(Palette.muted).lineLimit(1)
            .padding(.leading, 6)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(s.mode == "done" ? "" : s.header).font(brand(13, .medium)).foregroundColor(Palette.muted)
            .lineLimit(1).padding(.trailing, 6)
        }
        DynamicIslandExpandedRegion(.bottom) {
          LockCardBody(state: s, roomy: false).padding(.horizontal, 6)
        }
      } compactLeading: {
        HStack(spacing: 6) {
          Mark(size: 16)
          Text(s.mode == "done" ? s.workout : s.compactLeading)
            .font(brand(13, .bold)).foregroundColor(Palette.text).lineLimit(1)
        }
      } compactTrailing: {
        Text(s.compactTrailing)
          .font(brand(13, .heavy)).monospacedDigit()
          .foregroundColor(s.mode == "done" ? Palette.success : Palette.copperText).lineLimit(1)
      } minimal: {
        Mark(size: 16)
      }
      .widgetURL(URL(string: s.url))
      .keylineTint(Palette.copper)
    }
  }
}

/** The brand mark: the copper square with the ivory Step Up mark (logo-mark, small-size cut for 16 pt). */
struct Mark: View {
  let size: CGFloat
  var body: some View {
    Image("mark").resizable().interpolation(.high).frame(width: size, height: size)
      .clipShape(RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
      .accessibilityHidden(true)
  }
}

/** The lock-screen card: the header line (mark, workout, where), then the body. */
struct LockCardView: View {
  let state: LockCardState
  let roomy: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if state.mode != "done" {
        HStack(spacing: 7) {
          Mark(size: 18)
          Text(state.workout).lineLimit(1)
          Spacer(minLength: 8)
          Text(state.header).lineLimit(1)
        }
        .font(brand(13, .medium))
        .foregroundColor(Palette.muted)
      }
      LockCardBody(state: state, roomy: roomy)
    }
  }
}

/** What both the lock screen and the expanded Dynamic Island show under the header. */
struct LockCardBody: View {
  let state: LockCardState
  let roomy: Bool

  var body: some View {
    if state.mode == "done" {
      DoneRow(state: state)
    } else {
      VStack(alignment: .leading, spacing: roomy ? 10 : 8) {
        HStack(alignment: .center, spacing: 12) {
          VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
              if let tag = state.tag {
                Text(tag).font(brand(12, .heavy)).foregroundColor(Palette.ink)
                  .padding(.horizontal, 6).padding(.vertical, 2)
                  .background(RoundedRectangle(cornerRadius: 6).fill(Palette.copperText))
              }
              Text(state.exercise).font(brand(roomy ? 17 : 16, .bold)).foregroundColor(Palette.text)
                .lineLimit(1).minimumScaleFactor(0.8)
            }
            if let line = state.setLine {
              Text(line).font(brand(13, .bold)).foregroundColor(Palette.copperText).lineLimit(1)
            }
            if !state.amount.isEmpty {
              Amount(parts: state.amount, size: roomy ? 30 : 28)
            }
            if roomy && !state.segments.isEmpty {
              Segments(segments: state.segments)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          ActionButton(state: state, size: roomy ? 68 : 60)
        }
        if roomy, let text = state.nextText {
          VStack(alignment: .leading, spacing: 0) {
            Rectangle().fill(Palette.divider).frame(height: 1)
            HStack(spacing: 6) {
              let prefix = state.nextPrefix ?? ""
              if let tag = state.nextTag {
                if !prefix.isEmpty { Text(prefix) }
                Text(tag).font(brand(11, .heavy)).foregroundColor(Palette.copperText)
                  .padding(.horizontal, 5)
                  .overlay(RoundedRectangle(cornerRadius: 5).stroke(Palette.line, lineWidth: 1))
                Text(text).lineLimit(1)
              } else {
                // "Next: Set 3 · 45 lb × 10" as one line of text (one space after "Next:").
                Text(prefix.isEmpty ? text : "\(prefix) \(text)").lineLimit(1)
              }
            }
            .font(brand(13, .medium))
            .foregroundColor(Palette.muted)
            .padding(.top, 8)
          }
        }
      }
    }
  }
}

/** "45 lb × 10": numbers bold and tabular, "×" and "·" muted. */
struct Amount: View {
  let parts: [String]
  let size: CGFloat
  var body: some View {
    parts.enumerated().reduce(Text("")) { acc, item in
      let (i, part) = item
      let muted = part == "×" || part == "·"
      let piece = Text(part)
        .font(brand(size, muted ? .bold : .heavy))
        .foregroundColor(muted ? Palette.muted : Palette.text)
      return i == 0 ? piece : acc + Text(" ") + piece
    }
    .monospacedDigit()
    .lineLimit(1)
    .minimumScaleFactor(0.6)
  }
}

/** The progress bar: done copper, current ivory, to do dark. */
struct Segments: View {
  let segments: [String]
  var body: some View {
    let width: CGFloat = segments.count <= 4 ? (segments.count <= 3 ? 30 : 22) : max(8, 120 / CGFloat(segments.count))
    HStack(spacing: 6) {
      ForEach(Array(segments.enumerated()), id: \.offset) { _, s in
        Capsule()
          .fill(s == "done" ? Palette.copper : s == "current" ? Palette.text : Palette.divider)
          .frame(width: width, height: 6)
      }
    }
    .padding(.top, 2)
    .accessibilityHidden(true)
  }
}

/**
 * The round button. ✓ Done logs the set (iOS 17+). On iOS 16, and for "Choose in app" / "Enter in app", the whole card
 * opens the app on the set instead (widgetURL), so this only shows the words.
 */
struct ActionButton: View {
  let state: LockCardState
  let size: CGFloat

  var body: some View {
    if state.action == "tick" {
      if #available(iOS 17.0, *), state.buttons, let setId = state.setId {
        VStack(spacing: 5) {
          Button(intent: LogSetIntent(setId: setId)) {
            Tick(size: size)
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Log \(state.setLine ?? state.exercise)")
          Text(state.actionLabel).font(brand(12, .bold)).foregroundColor(Palette.text)
        }
      } else {
        // iOS 16: no buttons on a Live Activity. Tapping the card opens the app on this set.
        EmptyView()
      }
    } else {
      Text(state.actionLabel)
        .font(brand(14, .heavy)).foregroundColor(Palette.text)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .overlay(Capsule().stroke(Palette.line, lineWidth: 1.5))
        .fixedSize()
    }
  }
}

struct Tick: View {
  let size: CGFloat
  var body: some View {
    ZStack {
      Circle().fill(Palette.copper)
      Image(systemName: "checkmark").font(.system(size: size * 0.42, weight: .heavy)).foregroundColor(Palette.ink)
    }
    .frame(width: size, height: size)
  }
}

/** "All sets done · Upper body A · 6 of 6 exercises" with Finish (opens the app's finish screen). */
struct DoneRow: View {
  let state: LockCardState
  var body: some View {
    HStack(spacing: 14) {
      ZStack {
        Circle().fill(Palette.successBg)
        Image(systemName: "checkmark").font(.system(size: 22, weight: .heavy)).foregroundColor(Palette.success)
      }
      .frame(width: 52, height: 52)
      .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 3) {
        Text(state.exercise).font(brand(17, .bold)).foregroundColor(Palette.text)
        Text(state.header).font(brand(13, .medium)).foregroundColor(Palette.muted).lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      Text(state.actionLabel)
        .font(brand(14, .heavy)).foregroundColor(Palette.ink)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(Capsule().fill(Palette.text))
        .fixedSize()
    }
  }
}
