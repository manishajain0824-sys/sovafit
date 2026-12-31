package expo.modules.labelreader

import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * JS side: src/lib/label-reader-native.ts, which does not ask for this module on Android yet (the label photo stays
 * hidden there until it passes the accuracy test on a real phone). Same calls as the iPhone module: reads a label
 * photo that is already a file inside the app and returns its text with word positions as JSON. The photo is only
 * read: it is not copied, kept, logged or sent anywhere.
 */
class LabelReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LabelReader")

    // Which of the asked languages the bundled models read.
    Function("languages") { asked: List<String> ->
      LabelReaderGeometry.usable(asked)
    }

    // Off the main thread: reading takes a second or more.
    AsyncFunction("read") Coroutine { uri: String, languages: List<String> ->
      val parsed = Uri.parse(uri)
      val path = parsed.path
      if (parsed.scheme != "file" || path == null) throw LabelFileException()
      val known = LabelReaderGeometry.usable(languages)
      if (known.isEmpty()) throw LabelLanguageException()
      return@Coroutine withContext(Dispatchers.Default) {
        try {
          LabelReaderCore.read(File(path), known).toString()
        } catch (e: Exception) {
          // Never the photo's text or path in an error: only that it failed.
          throw LabelReadException()
        } catch (e: OutOfMemoryError) {
          throw LabelReadException()
        }
      }
    }
  }
}

internal class LabelFileException : CodedException("Only a photo file inside the app can be read.")

internal class LabelLanguageException : CodedException("This phone cannot read any of the asked languages.")

internal class LabelReadException : CodedException("The photo could not be read.")
