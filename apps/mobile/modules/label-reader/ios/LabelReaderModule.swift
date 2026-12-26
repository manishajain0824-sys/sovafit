import ExpoModulesCore

/**
 * JS side: src/lib/label-reader-native.ts. Reads a nutrition label photo that is already a file inside the app
 * (the camera's temporary copy) and returns its text with word positions as JSON. The photo is only read: it is not
 * copied, kept, logged or sent anywhere. The numbers are worked out in packages/shared (nutrition/label).
 */
public class LabelReaderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LabelReader")

    // Which of the asked languages this phone can read (older iOS versions know fewer).
    Function("languages") { (asked: [String]) -> [String] in
      LabelReaderCore.usable(asked)
    }

    // Runs off the main thread (Expo's default for an async function): reading takes a second or more.
    AsyncFunction("read") { (uri: String, languages: [String]) -> String in
      guard let url = URL(string: uri), url.isFileURL else {
        throw LabelFileException()
      }
      let langs = LabelReaderCore.usable(languages)
      guard !langs.isEmpty else { throw LabelLanguageException() }
      do {
        let reading = try LabelReaderCore.read(fileURL: url, languages: langs)
        let data = try JSONSerialization.data(withJSONObject: reading.json, options: [])
        return String(data: data, encoding: .utf8) ?? "{}"
      } catch {
        // Never the photo's text or path in an error: only that it failed.
        throw LabelReadException()
      }
    }
  }
}

final class LabelFileException: Exception {
  override var reason: String { "Only a photo file inside the app can be read." }
}

final class LabelLanguageException: Exception {
  override var reason: String { "This phone cannot read any of the asked languages." }
}

final class LabelReadException: Exception {
  override var reason: String { "The photo could not be read." }
}
