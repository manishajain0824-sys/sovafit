package expo.modules.labelreader

import expo.modules.labelreader.LabelReaderGeometry.Point
import expo.modules.labelreader.LabelReaderGeometry.Word
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Repairs for ML Kit's common misreadings, made before the shared rules see the text. The unit "g"
 * comes back as "o" or "9", a table's column line as "l", "ml" as "mi", and a small decimal point is lost. iPhone readings never pass through here.
 */
internal object LabelReaderText {
  private val COLUMN = Regex("(?<=\\d ?g)[l|](?=\\d|%|\\s|$)")
  private val HUNDRED = Regex("(?<![\\d.,])100 ?[oOq9](?![\\p{L}\\d])")
  private val ZERO = Regex("(?<=\\d)O(?= ?m?g(?![\\p{L}\\d]))")
  private val GRAMS = Regex("(\\d+[.,]\\d) ?g(?![\\p{L}\\d])")
  private val TRAILING_NINE = Regex("(?<![\\d.,])(\\d+[.,]\\d)9(?![\\d\\p{L}]| ?m?g(?!\\p{L}))")

  private val MILLILITRES = Regex("(?<![\\d.,])(100 ?m)i(?!\\p{L})")

  /** "100 g (40 g, %VD*): ..." opens Brazilian running text; in brackets the rules see that it is the 100 g amount. */
  private val RUNNING_HUNDRED = Regex("(?<![\\d.,])(100 ?(?:g|ml))\\b ?\\(\\d+(?:[.,]\\d+)? ?(?:g|ml)[.,] ?%[^)]{0,8}\\)")

  private val WHOLE = Regex("\\D{0,2}?(\\d{2,})(?:(?:mg|g|9|o|kcal|kj)?\\W{0,2})", RegexOption.IGNORE_CASE)
  private val DECIMAL = Regex("(\\d+)[.,](\\d+)")

  /**
   * Words read without their decimal point ("42") when another reading saw one with the same digits at the same
   * place ("4,2"): the new text of each, by position in `words` (which holds the words of every pass, in one frame).
   */
  fun decimals(words: List<Word>): Map<Int, String> {
    val seen = words.flatMap { w -> DECIMAL.findAll(w.t).map { box(w.q) to it }.toList() }
    val out = mutableMapOf<Int, String>()
    words.forEachIndexed { i, w ->
      val digits = WHOLE.matchEntire(w.t)?.groupValues?.get(1) ?: return@forEachIndexed
      val here = box(w.q)
      val best = seen.filter { (b, m) -> m.groupValues[1] + m.groupValues[2] == digits && samePlace(here, b) }
        .groupingBy { it.second.value }.eachCount().maxByOrNull { it.value }?.key ?: return@forEachIndexed
      out[i] = w.t.replaceFirst(digits, best)
    }
    return out
  }

  /** `line` with its first `old` word (not part of a longer number) written as `new`. */
  fun replaceWord(line: String, old: String, new: String): String {
    val m = Regex("(?<![\\d.,])" + Regex.escape(old) + "(?!\\d)").find(line) ?: return line
    return line.replaceRange(m.range, new)
  }

  private fun box(q: List<Point>) =
    LabelReaderGeometry.Box(q.minOf { it.x }, q.minOf { it.y }, q.maxOf { it.x }, q.maxOf { it.y })

  private fun samePlace(a: LabelReaderGeometry.Box, b: LabelReaderGeometry.Box): Boolean {
    val wa = a.x1 - a.x0
    val wb = b.x1 - b.x0
    return abs((b.y0 + b.y1) - (a.y0 + a.y1)) / 2 < 0.5 * min(a.y1 - a.y0, b.y1 - b.y0) &&
      abs((b.x0 + b.x1) - (a.x0 + a.x1)) / 2 < 0.35 * min(wa, wb) && max(wa, wb) < 1.6 * min(wa, wb)
  }

  /** The one-decimal gram values any reading of this photo showed with their unit. */
  fun stems(texts: List<String>): Set<String> =
    texts.flatMap { t -> GRAMS.findAll(t).map { it.groupValues[1].replace(',', '.') } }.toSet()

  fun repair(text: String, stems: Set<String>): String {
    val units = MILLILITRES.replace(ZERO.replace(HUNDRED.replace(COLUMN.replace(text, " "), "100 g"), "0")) { "${it.groupValues[1]}l" }
    val s = RUNNING_HUNDRED.replace(units) { "(${it.groupValues[1]})" }
    // "6,69" is "6,6 g" only when another reading of the same photo says so: 0,79 can be a real value.
    return TRAILING_NINE.replace(s) { m -> if (m.groupValues[1].replace(',', '.') in stems) "${m.groupValues[1]} g" else m.value }
  }
}
