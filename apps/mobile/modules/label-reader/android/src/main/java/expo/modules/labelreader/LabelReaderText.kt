package expo.modules.labelreader

/**
 * Repairs for ML Kit's common misreadings, made before the shared rules see the text. The unit "g"
 * comes back as "o" or "9", and a table's column line as "l". iPhone readings never pass through here.
 */
internal object LabelReaderText {
  private val COLUMN = Regex("(?<=\\d ?g)[l|](?=\\d|%|\\s|$)")
  private val HUNDRED = Regex("(?<![\\d.,])100 ?[oOq9](?![\\p{L}\\d])")
  private val ZERO = Regex("(?<=\\d)O(?= ?m?g(?![\\p{L}\\d]))")
  private val GRAMS = Regex("(\\d+[.,]\\d) ?g(?![\\p{L}\\d])")
  private val TRAILING_NINE = Regex("(?<![\\d.,])(\\d+[.,]\\d)9(?![\\d\\p{L}]| ?m?g(?!\\p{L}))")

  /** The one-decimal gram values any reading of this photo showed with their unit. */
  fun stems(texts: List<String>): Set<String> =
    texts.flatMap { t -> GRAMS.findAll(t).map { it.groupValues[1].replace(',', '.') } }.toSet()

  fun repair(text: String, stems: Set<String>): String {
    val s = ZERO.replace(HUNDRED.replace(COLUMN.replace(text, " "), "100 g"), "0")
    // "6,69" is "6,6 g" only when another reading of the same photo says so: 0,79 can be a real value.
    return TRAILING_NINE.replace(s) { m -> if (m.groupValues[1].replace(',', '.') in stems) "${m.groupValues[1]} g" else m.value }
  }
}
