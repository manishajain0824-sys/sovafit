package expo.modules.labelreader

import expo.modules.labelreader.LabelReaderGeometry.Line
import expo.modules.labelreader.LabelReaderGeometry.Point
import kotlin.math.PI
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LabelReaderGeometryTest {
  private fun line(x: Double, y: Double, w: Double, h: Double, t: String = "Protein") =
    Line(t, 1f, listOf(Point(x, y), Point(x + w, y), Point(x + w, y + h), Point(x, y + h)), emptyList())

  @Test
  fun `nutrient rows are found in the four languages`() {
    listOf("Energy", "PROTEIN 8 g", "Gorduras totais", "Yağ", "Şeker", "प्रोटीन", "Total Fat").forEach {
      assertTrue(it, LabelReaderGeometry.isKey(it))
    }
    listOf("Best before", "fatty", "Net weight").forEach { assertFalse(it, LabelReaderGeometry.isKey(it)) }
  }

  @Test
  fun `only the languages of the bundled models are usable`() {
    assertEquals(listOf("en-US", "hi-IN"), LabelReaderGeometry.usable(listOf("en-US", "zh-Hans", "hi-IN")))
  }

  @Test
  fun `a Turkish label is not read, not even with its English fallback`() {
    assertEquals(emptyList<String>(), LabelReaderGeometry.usable(listOf("tr-TR", "en-US")))
  }

  @Test
  fun `straightening puts the middle at zero and turns the lines level`() {
    val tilted = Line("Fat", 1f, listOf(Point(0.0, 0.0), Point(10.0, 10.0), Point(8.0, 12.0), Point(-2.0, 2.0)), emptyList())
    val angle = LabelReaderGeometry.angle(listOf(tilted))
    assertEquals(PI / 4, angle, 1e-9)
    val a = LabelReaderGeometry.straighten(tilted.q[0], angle, 20.0, 20.0)
    val b = LabelReaderGeometry.straighten(tilted.q[1], angle, 20.0, 20.0)
    assertEquals(a.y, b.y, 1e-9)
    assertEquals(0.0, LabelReaderGeometry.straighten(Point(10.0, 10.0), angle, 20.0, 20.0).x, 1e-9)
  }

  @Test
  fun `the table is wider to the right of the names and stays inside the photo`() {
    val keys = listOf(line(100.0, 100.0, 100.0, 10.0), line(100.0, 130.0, 100.0, 10.0))
    val box = LabelReaderGeometry.table(keys, 0.0, 1000.0, 1000.0)
    assertEquals(-430.0, box.x0, 1e-9)
    assertEquals(-180.0, box.x1, 1e-9)
    assertEquals(-450.0, box.y0, 1e-9)
    assertEquals(-335.0, box.y1, 1e-9)
    assertEquals(-500.0, LabelReaderGeometry.table(listOf(line(0.0, 0.0, 100.0, 10.0)), 0.0, 1000.0, 1000.0).x0, 1e-9)
  }

  @Test
  fun `enlarging is capped at five times and 4500 pixels`() {
    val box = LabelReaderGeometry.Box(0.0, 0.0, 450.0, 100.0)
    assertEquals(2.0, LabelReaderGeometry.scale(40.0, 20.0, box), 1e-9)
    assertEquals(5.0, LabelReaderGeometry.scale(60.0, 4.0, box), 1e-9)
    assertEquals(1.0, LabelReaderGeometry.scale(40.0, 20.0, LabelReaderGeometry.Box(0.0, 0.0, 4500.0, 100.0)), 1e-9)
  }

  @Test
  fun `the two halves of the table overlap by a line and a half each way`() {
    val (top, bottom) = LabelReaderGeometry.halves(LabelReaderGeometry.Box(0.0, 0.0, 100.0, 200.0), 10.0)
    assertEquals(LabelReaderGeometry.Box(0.0, 0.0, 100.0, 115.0), top)
    assertEquals(LabelReaderGeometry.Box(0.0, 85.0, 100.0, 200.0), bottom)
  }
}
