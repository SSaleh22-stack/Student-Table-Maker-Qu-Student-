package net.qustudent.widgets.car

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.util.LruCache
import androidx.car.app.model.CarColor
import androidx.car.app.model.CarIcon
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import java.io.File

/**
 * The pictures of the car screens, drawn here as bitmaps: a course's tile (its code on its colour,
 * as in the app's timetable), the large course picture of the lecture details, a coloured tile with
 * an icon for calendar events, and notebook pages read from the app's files. Icons are the
 * qw_car_* vector drawables, tinted.
 */
internal object CarArt {
  /**
   * Picture sizes, in pixels. Google asks for grid images within 128 x 128 dp, and car screens are
   * about 1x (the test car on 14 December 2026 was 800 x 400 at 160 dpi), so these leave room for
   * sharper screens. Every picture travels to Android Auto inside the screen it is on: bigger ones
   * only make each screen heavier.
   */
  const val GRID_IMAGE = 256
  /** The large picture of a details screen (a lecture, an event). */
  const val PANE_IMAGE = 320
  /** A notebook page opened on its own. */
  const val PAGE_IMAGE = 480

  private val cache = LruCache<String, Bitmap>(48)

  /** A white vector icon, tinted (or left for the host to colour). */
  fun icon(c: Context, res: Int, tint: CarColor? = null): CarIcon {
    val b = CarIcon.Builder(IconCompat.createWithResource(c, res))
    if (tint != null) b.setTint(tint)
    return b.build()
  }

  /** A colour for icons, the same in the car's day and night modes. */
  fun color(argb: Long): CarColor = CarColor.createCustom(argb.toInt(), argb.toInt())

  /** "CS 101" → ("CS", "101"); "MATH201" → ("MATH", "201"). */
  private fun splitCode(code: String): Pair<String, String> {
    val parts = code.trim().split(Regex("\\s+"), limit = 2)
    if (parts.size == 2) return parts[0] to parts[1]
    val m = Regex("^(\\D+?)(\\d.*)$").find(code.trim())
    return if (m != null) m.groupValues[1] to m.groupValues[2] else code.trim() to ""
  }

  /** The course's tile on a row: its code in two lines, dark on the course's soft colour. */
  fun courseTile(code: String, bg: Long, ink: Long, size: Int = 144): CarIcon {
    val bmp = cached("tile|$code|$bg|$ink|$size") {
      val b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val cv = Canvas(b)
      val p = Paint(Paint.ANTI_ALIAS_FLAG)
      p.color = bg.toInt()
      cv.drawRoundRect(RectF(0f, 0f, size.toFloat(), size.toFloat()), size * 0.24f, size * 0.24f, p)
      val (top, bottom) = splitCode(code)
      p.color = ink.toInt()
      p.textAlign = Paint.Align.CENTER
      p.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      fitText(p, top, size * (if (top.length > 3) 0.26f else 0.32f), size * 0.84f)
      val y1 = if (bottom.isEmpty()) size * 0.5f - (p.ascent() + p.descent()) / 2 else size * 0.48f
      cv.drawText(top, size / 2f, y1, p)
      if (bottom.isNotEmpty()) {
        p.typeface = Typeface.DEFAULT
        p.alpha = 210
        fitText(p, bottom, size * 0.24f, size * 0.84f)
        cv.drawText(bottom, size / 2f, size * 0.78f, p)
      }
      b
    } ?: blank()
    return CarIcon.Builder(IconCompat.createWithBitmap(bmp)).build()
  }

  /** The large picture of the lecture details: the course code big, and a line under it ("شعبة 03"). */
  fun courseImage(code: String, under: String, bg: Long, ink: Long, size: Int = PANE_IMAGE): CarIcon {
    val bmp = cached("image|$code|$under|$bg|$ink|$size") {
      val b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val cv = Canvas(b)
      val p = Paint(Paint.ANTI_ALIAS_FLAG)
      p.color = bg.toInt()
      cv.drawRoundRect(RectF(0f, 0f, size.toFloat(), size.toFloat()), size * 0.1f, size * 0.1f, p)
      val (top, bottom) = splitCode(code)
      p.color = ink.toInt()
      p.textAlign = Paint.Align.CENTER
      p.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      fitText(p, top, size * 0.3f, size * 0.86f)
      cv.drawText(top, size / 2f, size * 0.44f, p)
      p.typeface = Typeface.DEFAULT
      p.alpha = 210
      if (bottom.isNotEmpty()) {
        fitText(p, bottom, size * 0.17f, size * 0.86f)
        cv.drawText(bottom, size / 2f, size * 0.66f, p)
      }
      if (under.isNotEmpty()) {
        fitText(p, under, size * 0.075f, size * 0.86f)
        cv.drawText(under, size / 2f, size * 0.84f, p)
      }
      b
    } ?: blank()
    return CarIcon.Builder(IconCompat.createWithBitmap(bmp)).build()
  }

  /** A calendar event's tile: a white icon on its kind's colour. */
  fun kindTile(c: Context, res: Int, color: Long, size: Int = 144): CarIcon {
    val bmp = cached("kind|$res|$color|$size") {
      val b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val cv = Canvas(b)
      val p = Paint(Paint.ANTI_ALIAS_FLAG)
      p.color = color.toInt()
      cv.drawRoundRect(RectF(0f, 0f, size.toFloat(), size.toFloat()), size * 0.24f, size * 0.24f, p)
      ContextCompat.getDrawable(c, res)?.mutate()?.let { d ->
        val pad = (size * 0.22f).toInt()
        d.setBounds(pad, pad, size - pad, size - pad)
        d.setTint(0xFFFFFFFF.toInt())
        d.draw(cv)
      }
      b
    } ?: blank()
    return CarIcon.Builder(IconCompat.createWithBitmap(bmp)).build()
  }

  /** A notebook cover or page saved by the app, scaled down to `maxSide`; null when the file is missing. */
  fun fileImage(file: File, maxSide: Int = PAGE_IMAGE): CarIcon? {
    if (!file.isFile) return null
    val bmp = cached("file|${file.path}|${file.lastModified()}|$maxSide") {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, bounds)
      var sample = 1
      while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
      val decoded = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
      // inSampleSize only halves: scale the rest of the way (a 360 x 510 cover to 181 x 256).
      val side = if (decoded == null) 0 else maxOf(decoded.width, decoded.height)
      if (decoded == null || side <= maxSide) {
        decoded
      } else {
        val k = maxSide.toFloat() / side
        Bitmap.createScaledBitmap(decoded, maxOf(1, (decoded.width * k).toInt()), maxOf(1, (decoded.height * k).toInt()), true)
          .also { if (it !== decoded) decoded.recycle() }
      }
    } ?: return null
    return CarIcon.Builder(IconCompat.createWithBitmap(bmp)).build()
  }

  private fun blank(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)

  private fun fitText(p: Paint, s: String, size: Float, maxWidth: Float) {
    p.textSize = size
    val w = p.measureText(s)
    if (w > maxWidth) p.textSize = size * maxWidth / w
  }

  private fun cached(key: String, make: () -> Bitmap?): Bitmap? {
    cache.get(key)?.let { return it }
    val b = try {
      make()
    } catch (_: Throwable) {
      null
    } ?: return null
    cache.put(key, b)
    return b
  }
}
