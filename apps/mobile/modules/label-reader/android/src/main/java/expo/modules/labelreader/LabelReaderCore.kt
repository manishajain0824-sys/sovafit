package expo.modules.labelreader

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.labelreader.LabelReaderGeometry.Line
import expo.modules.labelreader.LabelReaderGeometry.Point
import expo.modules.labelreader.LabelReaderGeometry.Word
import java.io.File
import java.io.IOException
import kotlin.math.max
import kotlin.math.min
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reads the text of a nutrition label photo with Google ML Kit, on the phone: the picture and its text are not sent
 * anywhere. The steps and the JSON are those of ios/LabelReaderCore.swift (which the label rules were tested with):
 *   1. read the whole photo; with few nutrient words, try it turned and enlarged;
 *   2. straighten by the angle of the nutrient lines, crop the table, and read it again at seven text sizes, plain and
 *      high-contrast; then a few more readings sharpened, in harder contrast, and of each half of the table (ML Kit loses
 *      small decimal points, and these recover more of them).
 * Common misreadings are then repaired (LabelReaderText).
 * iOS also reads with two older Apple models for a lone digit in a cell; ML Kit has no such second model.
 * No Expo import here, so the same file also runs in a bare test app to score it against the test photos.
 */
internal object LabelReaderCore {
  /** Call off the main thread: it waits for each reading. */
  fun read(file: File, languages: List<String>): JSONObject {
    val latin = TextRecognizerOptions.DEFAULT_OPTIONS
    // Indian labels: the Devanagari model often misreads Latin digits, so the Latin model reads them too.
    val options = if (languages.any { it.startsWith("hi") }) {
      listOf(latin, DevanagariTextRecognizerOptions.Builder().build())
    } else {
      listOf(latin)
    }
    val img = upright(file)
    val readings = options.map { o ->
      val recognizer = TextRecognition.getClient(o)
      try {
        read(recognizer, img)
      } finally {
        recognizer.close()
      }
    }
    val passes = readings.flatMap { r -> r.getJSONArray("passes").let { a -> List(a.length()) { a.getJSONObject(it) } } }
    repair(passes)
    return readings.first().put("passes", JSONArray(passes))
  }

  /** Rewrites the usual misreadings in every line and word, using what all the passes of this photo saw. */
  private fun repair(passes: List<JSONObject>) {
    val items = passes.flatMap { p ->
      val lines = p.getJSONArray("lines")
      List(lines.length()) { lines.getJSONObject(it) }.flatMap { l ->
        val words = l.getJSONArray("w")
        listOf(l) + List(words.length()) { words.getJSONObject(it) }
      }
    }
    val stems = LabelReaderText.stems(items.map { it.getString("t") })
    items.forEach { it.put("t", LabelReaderText.repair(it.getString("t"), stems)) }
    restoreDecimals(passes)
  }

  private fun restoreDecimals(passes: List<JSONObject>) {
    val found = passes.flatMap { p ->
      val lines = p.getJSONArray("lines")
      List(lines.length()) { lines.getJSONObject(it) }.flatMap { l ->
        val words = l.getJSONArray("w")
        List(words.length()) { l to words.getJSONObject(it) }
      }
    }
    val words = found.map { (_, w) ->
      val q = w.getJSONArray("q")
      Word(w.getString("t"), List(q.length()) { q.getJSONArray(it).let { c -> Point(c.getDouble(0), c.getDouble(1)) } })
    }
    for ((i, new) in LabelReaderText.decimals(words)) {
      val (line, word) = found[i]
      line.put("t", LabelReaderText.replaceWord(line.getString("t"), words[i].t, new))
      word.put("t", new)
    }
  }

  private fun read(recognizer: TextRecognizer, img0: Bitmap): JSONObject {
    var img = img0
    var first = lines(recognizer, img)
    var turned = 0
    var best = LabelReaderGeometry.keyCount(first)
    if (best < 4) {
      // Few nutrient words: maybe the pack is sideways or the label is small. Try turned and enlarged copies.
      for ((quarters, big) in listOf(1 to 1f, 3 to 1f, 2 to 1f, 0 to 2f, 1 to 2f, 3 to 2f)) {
        if (best >= 4) break
        val t = turn(img0, quarters, big) ?: continue
        val r = lines(recognizer, t)
        if (LabelReaderGeometry.keyCount(r) > best) {
          best = LabelReaderGeometry.keyCount(r)
          first = r
          img = t
          turned = quarters
        }
      }
    }
    val width = img.width.toDouble()
    val height = img.height.toDouble()
    val keys = first.filter { LabelReaderGeometry.isKey(it.t) }
    val angle = LabelReaderGeometry.angle(if (keys.size >= 2) keys else first)
    fun straight(p: Point) = LabelReaderGeometry.straighten(p, angle, width, height)
    val passes = JSONArray().put(pass(0.0, first, ::straight))
    if (keys.size >= 2) {
      val box = LabelReaderGeometry.table(keys, angle, width, height)
      val lineHeight = max(4.0, LabelReaderGeometry.median(keys.map { LabelReaderGeometry.height(it) }))
      // One more reading: a part of the straightened photo, enlarged so that a line is about `target` pixels high.
      fun readCrop(target: Double, part: LabelReaderGeometry.Box, paint: Paint, sharp: Boolean = false) {
        val s = LabelReaderGeometry.scale(target, lineHeight, part)
        val w = ((part.x1 - part.x0) * s).toInt()
        val h = ((part.y1 - part.y0) * s).toInt()
        if (w < 40 || h < 40) return
        var crop = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(crop).apply {
          drawColor(Color.rgb(153, 153, 153))
          scale(s.toFloat(), s.toFloat())
          translate(-part.x0.toFloat(), -part.y0.toFloat())
          rotate(-Math.toDegrees(angle).toFloat())
          translate((-width / 2).toFloat(), (-height / 2).toFloat())
          drawBitmap(img, 0f, 0f, paint)
        }
        if (sharp) crop = sharpen(crop)
        passes.put(pass(target, lines(recognizer, crop)) { Point(it.x / s + part.x0, it.y / s + part.y0) })
        crop.recycle()
      }
      // Each size is read as is and in high-contrast grey, which helps with coloured and glossy packs.
      for (target in listOf(20.0, 26.0, 32.0, 40.0, 50.0, 60.0, 80.0)) for (paint in listOf(plain, contrast(2.6f))) {
        readCrop(target, box, paint)
      }
      for (target in listOf(26.0, 40.0, 60.0)) readCrop(target, box, plain, sharp = true)
      for (target in listOf(32.0, 50.0)) {
        readCrop(target, box, contrast(5f))
        LabelReaderGeometry.halves(box, lineHeight).forEach { readCrop(target, it, plain) }
      }
    }
    return JSONObject()
      .put("deg", Math.toDegrees(angle))
      .put("keys", keys.size)
      .put("turned", turned)
      .put("passes", passes)
  }

  private val plain = Paint(Paint.FILTER_BITMAP_FLAG)

  /** High-contrast grey: `k` times the difference from mid grey. */
  private fun contrast(k: Float) = Paint(Paint.FILTER_BITMAP_FLAG).apply {
    val row = floatArrayOf(.3f * k, .59f * k, .11f * k, 0f, 128f * (1 - k))
    colorFilter = ColorMatrixColorFilter(floatArrayOf(*row, *row, *row, 0f, 0f, 0f, 1f, 0f))
  }

  /** A copy with edges made stronger (each pixel pushed away from its four neighbours); `src` is freed. */
  private fun sharpen(src: Bitmap): Bitmap {
    val w = src.width
    val h = src.height
    val a = IntArray(w * h)
    src.getPixels(a, 0, w, 0, 0, w, h)
    src.recycle()
    val out = a.clone()
    val r = max(1, min(w, h) / 600)
    for (y in r until h - r) for (x in r until w - r) {
      val i = y * w + x
      var c = -0x1000000
      for (shift in intArrayOf(16, 8, 0)) {
        val v = (a[i] shr shift) and 255
        val around = (((a[i - r] shr shift) and 255) + ((a[i + r] shr shift) and 255) +
          ((a[i - r * w] shr shift) and 255) + ((a[i + r * w] shr shift) and 255)) / 4
        c = c or ((v + (v - around) * 3 / 2).coerceIn(0, 255) shl shift)
      }
      out[i] = c
    }
    return Bitmap.createBitmap(out, w, h, Bitmap.Config.ARGB_8888)
  }

  /** One ML Kit reading of an image: lines with their corners and each word's corners, in the image's pixels. */
  private fun lines(recognizer: TextRecognizer, img: Bitmap): List<Line> {
    val text = Tasks.await(recognizer.process(InputImage.fromBitmap(img, 0)))
    return text.textBlocks.flatMap { it.lines }.mapNotNull { line ->
      val q = corners(line.cornerPoints) ?: return@mapNotNull null
      val words = line.elements.mapNotNull { e -> corners(e.cornerPoints)?.let { Word(e.text, it) } }
      Line(line.text, line.confidence, q, words)
    }
  }

  private fun corners(points: Array<android.graphics.Point>?): List<Point>? =
    points?.takeIf { it.size == 4 }?.map { Point(it.x.toDouble(), it.y.toDouble()) }

  private fun pass(px: Double, lines: List<Line>, frame: (Point) -> Point): JSONObject {
    fun quad(q: List<Point>) = JSONArray(q.map { p -> frame(p).let { JSONArray().put(it.x).put(it.y) } })
    val out = lines.map { l ->
      JSONObject()
        .put("t", l.t)
        .put("c", l.c.toDouble())
        .put("q", quad(l.q))
        .put("w", JSONArray(l.w.map { JSONObject().put("t", it.t).put("q", quad(it.q)) }))
    }
    return JSONObject().put("px", px).put("lines", JSONArray(out))
  }

  /** The photo the right way up (applies the camera's rotation tag), at most 6000 px on its long side. */
  private fun upright(file: File): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / sample > 6000) sample *= 2
    val options = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val img = BitmapFactory.decodeFile(file.path, options) ?: throw IOException("cannot open")
    val m = Matrix()
    when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> m.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { m.setRotate(90f); m.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_90 -> m.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> { m.setRotate(270f); m.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_270 -> m.setRotate(270f)
      else -> return img
    }
    return Bitmap.createBitmap(img, 0, 0, img.width, img.height, m, true)
  }

  /** A copy turned by `quarters` quarter turns anticlockwise and enlarged `k` times (null when it would be too large). */
  private fun turn(img: Bitmap, quarters: Int, k: Float): Bitmap? {
    if (max(img.width, img.height) * k > 7000) return null
    val m = Matrix().apply {
      setScale(k, k)
      postRotate(-90f * quarters)
    }
    return try {
      Bitmap.createBitmap(img, 0, 0, img.width, img.height, m, true)
    } catch (e: OutOfMemoryError) {
      null
    }
  }
}
