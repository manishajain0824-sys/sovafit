package expo.modules.labelreader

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
}
