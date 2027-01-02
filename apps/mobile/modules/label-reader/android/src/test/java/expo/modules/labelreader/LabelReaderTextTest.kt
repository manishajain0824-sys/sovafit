package expo.modules.labelreader

import expo.modules.labelreader.LabelReaderGeometry.Point
import expo.modules.labelreader.LabelReaderGeometry.Word
import org.junit.Assert.assertEquals
import org.junit.Test

class LabelReaderTextTest {
  private fun fix(text: String, seen: List<String> = emptyList()) = LabelReaderText.repair(text, LabelReaderText.stems(seen + text))

  @Test fun readsAColumnLineAfterTheUnitAsASpace() {
    assertEquals("100 g 30 g %VD", fix("100 gl30 gl%VD"))
  }

  @Test fun repairsAMisreadUnitOnTheHundredGramHeader() {
    assertEquals("Besin 100 g", fix("Besin 100 o"))
    assertEquals("100 g", fix("1009"))
    assertEquals("1000", fix("1000"))
  }

  @Test fun repairsALetterReadForZeroBeforeAUnit() {
    assertEquals("10 mg", fix("1O mg"))
  }

  @Test fun readsATrailingNineAsGramsOnlyWhenAnotherPassShowsIt() {
    assertEquals("6,6 g", fix("6,69", listOf("6,6 g")))
    assertEquals("0,79", fix("0,79"))
    assertEquals("6,69 g", fix("6,69 g", listOf("6,6g")))
  }

  @Test fun readsMiAsMlAfterAHundred() {
    assertEquals("100 ml 19,5 g", fix("100 mi 19,5 g"))
    assertEquals("100 mix", fix("100 mix"))
  }

  @Test fun putsAHundredGramHeadingOfRunningTextInBrackets() {
    assertEquals("(100 g): Valor 294 kcal", fix("100 g (40 g. %VD\"): Valor 294 kcal"))
    assertEquals("100 g (40 g)", fix("100 g (40 g)"))
  }

  private fun word(t: String, x: Double, y: Double = 0.0) =
    Word(t, listOf(Point(x, y), Point(x + 40, y), Point(x + 40, y + 10), Point(x, y + 10)))

  @Test fun givesANumberTheDecimalPointAnotherPassSawAtTheSamePlace() {
    val words = listOf(word("42g", 100.0), word("4,2g", 102.0))
    assertEquals(mapOf(0 to "4,2g"), LabelReaderText.decimals(words))
  }

  @Test fun leavesANumberWhosePointWasSeenElsewhereOrWithOtherDigits() {
    assertEquals(emptyMap<Int, String>(), LabelReaderText.decimals(listOf(word("42", 100.0), word("4.2", 300.0))))
    assertEquals(emptyMap<Int, String>(), LabelReaderText.decimals(listOf(word("42", 100.0), word("4.2", 100.0, 40.0))))
    assertEquals(emptyMap<Int, String>(), LabelReaderText.decimals(listOf(word("43", 100.0), word("4.2", 100.0))))
    assertEquals(emptyMap<Int, String>(), LabelReaderText.decimals(listOf(word("4", 100.0), word("4.0", 100.0))))
  }

  @Test fun rewritesTheNumberInsideItsLine() {
    assertEquals("Fat 4.2 g 42%", LabelReaderText.replaceWord("Fat 42 g 42%", "42", "4.2"))
    assertEquals("142 g", LabelReaderText.replaceWord("142 g", "42", "4.2"))
  }
}
