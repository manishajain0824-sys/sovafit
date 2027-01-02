package expo.modules.labelreader

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * The sums behind the reader's steps (LabelReaderCore), with no Android types so they run in unit tests. They are the
 * same as in ios/LabelReaderCore.swift: keep the two in step.
 */
internal object LabelReaderGeometry {
  data class Point(val x: Double, val y: Double)

  data class Word(val t: String, val q: List<Point>)

  /** `q` is the four corners: top left, top right, bottom right, bottom left (pixels, y down). */
  data class Line(val t: String, val c: Float, val q: List<Point>, val w: List<Word>)

  data class Box(val x0: Double, val y0: Double, val x1: Double, val y1: Double)

  /** Words that mark a nutrient row (English, Portuguese, Turkish, Hindi). */
  private val KEY = Regex(
    "energ|enerj|prote|carb|karb|fat\\b|gordura|ya[gğ]\\b|sod|sód|tuz|sugar|açúcar|[sş]eker|fibr|\\blif\\b|satur|doymu|ऊर्जा|प्रोटीन|वसा",
    RegexOption.IGNORE_CASE
  )

  fun isKey(s: String): Boolean = KEY.containsMatchIn(s)

  fun keyCount(lines: List<Line>): Int = lines.count { isKey(it.t) }

  private val LANGUAGES = setOf("en", "pt", "hi")

  /**
   * The languages this reader takes, of the ones asked for. Turkey is left out: its labels miss the accuracy bar on
   * Android, so a Turkish request gets nothing, not even its English fallback.
   */
  fun usable(asked: List<String>): List<String> =
    if (asked.any { it.substringBefore('-') == "tr" }) emptyList() else asked.filter { it.substringBefore('-') in LANGUAGES }

  fun median(v: List<Double>): Double = if (v.isEmpty()) 0.0 else v.sorted()[v.size / 2]

  /** A line's height (its left edge). */
  fun height(l: Line): Double = hypot(l.q[3].x - l.q[0].x, l.q[3].y - l.q[0].y)

  private fun length(l: Line) = hypot(l.q[1].x - l.q[0].x, l.q[1].y - l.q[0].y)

  private fun slope(l: Line) = atan2(l.q[1].y - l.q[0].y, l.q[1].x - l.q[0].x)

  /** The angle (radians) the lines run at: the longest line's, corrected by the median difference of the others. */
  fun angle(lines: List<Line>): Double {
    val long = lines.maxByOrNull { length(it) } ?: return 0.0
    val base = slope(long)
    val diffs = lines.map {
      var d = slope(it) - base
      while (d > PI) d -= 2 * PI
      while (d < -PI) d += 2 * PI
      d
    }
    return base + median(diffs)
  }

  /** A point of a `width` x `height` image in the straightened frame: centred, turned back by `angle`. */
  fun straighten(p: Point, angle: Double, width: Double, height: Double): Point {
    val x = p.x - width / 2
    val y = p.y - height / 2
    val ca = cos(-angle)
    val sa = sin(-angle)
    return Point(x * ca - y * sa, x * sa + y * ca)
  }

  /** The nutrient table around the nutrient lines, in the straightened frame, kept inside the photo's bounds. */
  fun table(keys: List<Line>, angle: Double, width: Double, height: Double): Box {
    val ks = keys.flatMap { k -> k.q.map { straighten(it, angle, width, height) } }
    val lh = max(4.0, median(keys.map { height(it) }))
    var x0 = ks.minOf { it.x }
    var x1 = ks.maxOf { it.x }
    var y0 = ks.minOf { it.y }
    var y1 = ks.maxOf { it.y }
    val kw = x1 - x0
    x0 -= max(3 * lh, 0.3 * kw)
    x1 += max(12 * lh, 1.0 * kw)
    y0 -= 5 * lh
    y1 += 2.5 * lh
    val cs = listOf(Point(0.0, 0.0), Point(width, 0.0), Point(width, height), Point(0.0, height))
      .map { straighten(it, angle, width, height) }
    return Box(max(x0, cs.minOf { it.x }), max(y0, cs.minOf { it.y }), min(x1, cs.maxOf { it.x }), min(y1, cs.maxOf { it.y }))
  }

  /** The top and bottom halves of the table, each reaching a line and a half past the middle so no row is cut. */
  fun halves(box: Box, lineHeight: Double): List<Box> {
    val mid = (box.y0 + box.y1) / 2
    val over = 1.5 * lineHeight
    return listOf(Box(box.x0, box.y0, box.x1, min(box.y1, mid + over)), Box(box.x0, max(box.y0, mid - over), box.x1, box.y1))
  }

  /** How much to enlarge the table so a line is about `target` pixels high (at most 5 times, 4500 px long side). */
  fun scale(target: Double, lineHeight: Double, box: Box): Double =
    minOf(target / lineHeight, 4500 / max(box.x1 - box.x0, box.y1 - box.y0), 5.0)
}
