package net.qustudent.widgets.car

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.car.app.AppManager
import androidx.car.app.CarAppPermission
import androidx.car.app.CarContext
import androidx.car.app.SurfaceCallback
import androidx.car.app.SurfaceContainer
import androidx.core.content.ContextCompat
import net.qustudent.widgets.R
import java.io.File

/**
 * A notebook page drawn on the car's own surface. Car templates show a picture only beside rows (the
 * pane) or as a tile; a page this big needs one of the templates that give the app the surface. Which
 * one, the build decides (plugins/withCarApps.ts):
 *
 * - FULL (carNotebookFullScreen): the page fills the screen from side to side, with nothing on it.
 *   NavigationTemplate, which has no card and hides its buttons after a few seconds. Dragging, a pinch
 *   and a double tap move and zoom the page (PageView). While the car moves the page is hidden.
 * - BESIDE: MapWithContentTemplate (car API level 7), which always keeps a card beside the page. The
 *   whole page goes in the part the card leaves free (the visible area), with its number under it.
 *
 * Turning a page only draws again: the template stays the same, so it never counts towards the car's
 * limit of screens in a row.
 *
 * Calls from the car come on the main thread; the page picture is decoded there too, once per page.
 */
internal class PageSurface(private val cx: CarContext, private val c: CarTxt, val mode: Mode) : SurfaceCallback {
  enum class Mode { FULL, BESIDE }

  private val handler = Handler(Looper.getMainLooper())
  private val redraw = Runnable { draw() }
  private var redrawAt = 0L

  private var container: SurfaceContainer? = null
  /** What the car's buttons leave free now, and what they leave free while they show. */
  private var visible: Rect? = null
  private var stable: Rect? = null
  private var files: List<File> = emptyList()
  private var index = 0
  private var page: Pair<String, Bitmap>? = null

  private val view = PageView()
  private var numberUntil = 0L

  /** The car is moving: a page that fills the screen is hidden until it stops. */
  var hidden = false
    set(value) {
      if (field == value) return
      field = value
      draw()
    }

  /** Starts drawing when the screen opens: false when the car refuses, and the pane is used instead. */
  fun attach(): Boolean = try {
    cx.getCarService(AppManager::class.java).setSurfaceCallback(this)
    true
  } catch (_: Exception) {
    false
  }

  fun detach() {
    handler.removeCallbacks(redraw)
    try {
      cx.getCarService(AppManager::class.java).setSurfaceCallback(null)
    } catch (_: Exception) {
    }
    container = null
  }

  /** The page to show (`files` in page order), drawn now if the car has given its surface. */
  fun show(files: List<File>, index: Int) {
    val turned = this.files.isEmpty() || index != this.index
    this.files = files
    this.index = index
    if (turned) {
      view.toTop()
      numberUntil = SystemClock.uptimeMillis() + NUMBER_MS
    }
    draw()
  }

  /** The + and − buttons. */
  fun zoom(k: Float) {
    if (hidden) return
    view.zoomBy(k)
    soon()
  }

  override fun onSurfaceAvailable(surfaceContainer: SurfaceContainer) {
    container = surfaceContainer
    draw()
  }

  override fun onSurfaceDestroyed(surfaceContainer: SurfaceContainer) {
    container = null
  }

  override fun onVisibleAreaChanged(visibleArea: Rect) {
    visible = Rect(visibleArea)
    draw()
  }

  override fun onStableAreaChanged(stableArea: Rect) {
    stable = Rect(stableArea)
    if (mode == Mode.FULL) draw()
  }

  override fun onScroll(distanceX: Float, distanceY: Float) {
    if (mode != Mode.FULL || hidden) return
    view.drag(distanceX, distanceY)
    soon()
  }

  override fun onScale(focusX: Float, focusY: Float, scaleFactor: Float) {
    if (mode != Mode.FULL || hidden) return
    view.zoomBy(scaleFactor, focusX, focusY)
    soon()
  }

  /** Draws within a frame: a drag reports more often than the screen can be drawn. */
  private fun soon() = drawIn(FRAME_MS)

  private fun drawIn(ms: Long) {
    val at = SystemClock.uptimeMillis() + ms
    if (redrawAt != 0L && redrawAt <= at) return
    handler.removeCallbacks(redraw)
    redrawAt = at
    handler.postAtTime(redraw, at)
  }

  private fun draw() {
    handler.removeCallbacks(redraw)
    redrawAt = 0L
    val sc = container ?: return
    val surface = sc.surface ?: return
    if (!surface.isValid || sc.width <= 0 || sc.height <= 0) return
    val canvas = try {
      surface.lockCanvas(null)
    } catch (_: Exception) {
      null
    } ?: return
    try {
      canvas.drawColor(BACKGROUND)
      when {
        mode == Mode.BESIDE -> paintBeside(canvas, sc)
        hidden -> paintHidden(canvas, sc)
        else -> paintFull(canvas, sc)
      }
    } catch (_: Throwable) {
      // A page that can't be drawn leaves the plain background.
    } finally {
      try {
        surface.unlockCanvasAndPost(canvas)
      } catch (_: Exception) {
      }
    }
  }

  private fun dp(sc: SurfaceContainer) = (if (sc.dpi > 0) sc.dpi else 160) / 160f

  /** An area the car reported, when it makes sense for this surface. */
  private fun within(area: Rect?, sc: SurfaceContainer): Rect? =
    area?.takeIf { it.width() > 0 && it.height() > 0 && Rect(0, 0, sc.width, sc.height).contains(it) }

  /** The page as wide as the screen, or closer. */
  private fun paintFull(canvas: Canvas, sc: SurfaceContainer) {
    val bmp = files.getOrNull(index)?.let { bitmap(it) } ?: return
    val buttons = within(stable, sc)
    view.screen(sc.width, sc.height, buttons?.top ?: 0, if (buttons == null) 0 else sc.height - buttons.bottom)
    view.page(bmp.width, bmp.height)
    val p = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val dst = RectF(view.left, view.top, view.left + view.width, view.top + view.height)
    p.color = PAPER
    canvas.drawRect(dst, p)
    canvas.drawBitmap(bmp, null, dst, p)

    // The page's number, for a moment after it opens.
    val left = numberUntil - SystemClock.uptimeMillis()
    if (files.size > 1 && left > 0) {
      paintNumber(canvas, sc, p)
      drawIn(left)
    }
  }

  /** "صفحة 2 من 14" in a pill at the bottom, on the side away from the car's zoom buttons. */
  private fun paintNumber(canvas: Canvas, sc: SurfaceContainer, p: Paint) {
    val dp = dp(sc)
    val area = within(visible, sc) ?: Rect(0, 0, sc.width, sc.height)
    val text = c.pageOf(index + 1, files.size)
    p.textSize = 16 * dp
    p.textAlign = Paint.Align.CENTER
    val w = p.measureText(text) + 28 * dp
    val h = 34 * dp
    val margin = 12 * dp
    val x = if (carRtl()) area.right - margin - w else area.left + margin
    val pill = RectF(x, area.bottom - margin - h, x + w, area.bottom - margin)
    p.color = PILL
    canvas.drawRoundRect(pill, h / 2, h / 2, p)
    p.color = PAPER
    canvas.drawText(text, pill.centerX(), pill.centerY() - (p.ascent() + p.descent()) / 2, p)
  }

  /** While the car moves: a car, "pages show only while stopped" and what to do. */
  private fun paintHidden(canvas: Canvas, sc: SurfaceContainer) {
    val dp = dp(sc)
    val x = sc.width / 2f
    val y = sc.height / 2f
    ContextCompat.getDrawable(cx, R.drawable.qw_car_car)?.mutate()?.let { d ->
      val half = 32 * dp
      d.setBounds((x - half).toInt(), (y - 84 * dp).toInt(), (x + half).toInt(), (y - 20 * dp).toInt())
      d.setTint(MUTED)
      d.draw(canvas)
    }
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    p.textAlign = Paint.Align.CENTER
    p.color = PAPER
    fit(p, c.pagesWhenStopped, 26 * dp, sc.width * 0.9f)
    canvas.drawText(c.pagesWhenStopped, x, y + 20 * dp, p)
    p.color = INK
    fit(p, c.stopToRead, 19 * dp, sc.width * 0.9f)
    canvas.drawText(c.stopToRead, x, y + 58 * dp, p)
  }

  private fun fit(p: Paint, s: String, size: Float, maxWidth: Float) {
    p.textSize = size
    val w = p.measureText(s)
    if (w > maxWidth) p.textSize = size * maxWidth / w
  }

  /** The whole page in the space beside the car's card. */
  private fun paintBeside(canvas: Canvas, sc: SurfaceContainer) {
    val bmp = files.getOrNull(index)?.let { bitmap(it) } ?: return
    val dp = dp(sc)
    // The visible area leaves out the car's card and buttons; before the car reports it, the whole surface.
    val area = within(visible, sc) ?: Rect(0, 0, sc.width, sc.height)
    val margin = 8 * dp
    val counter = files.size > 1
    val counterH = if (counter) 26 * dp else 0f
    val box = RectF(area.left + margin, area.top + margin, area.right - margin, area.bottom - margin - counterH)
    if (box.width() <= 0 || box.height() <= 0) return

    val k = minOf(box.width() / bmp.width, box.height() / bmp.height)
    val w = bmp.width * k
    val h = bmp.height * k
    val dst = RectF(box.centerX() - w / 2, box.centerY() - h / 2, box.centerX() + w / 2, box.centerY() + h / 2)
    val p = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    // Paper behind the picture, for pages saved with a see-through background.
    p.color = PAPER
    canvas.drawRect(dst, p)
    canvas.drawBitmap(bmp, null, dst, p)

    if (counter) {
      p.color = INK
      p.textSize = 13 * dp
      p.textAlign = Paint.Align.CENTER
      val text = c.pageOf(index + 1, files.size)
      val y = dst.bottom + 6 * dp + (counterH - 6 * dp) / 2 - (p.ascent() + p.descent()) / 2
      canvas.drawText(text, dst.centerX(), y, p)
    }
  }

  /** The page's picture, decoded once while it is shown. */
  private fun bitmap(file: File): Bitmap? {
    val key = "${file.path}|${file.lastModified()}"
    page?.let { (k, b) -> if (k == key) return b }
    val b = try {
      BitmapFactory.decodeFile(file.path)
    } catch (_: Throwable) {
      null
    } ?: return null
    page = key to b
    return b
  }

  companion object {
    private const val BACKGROUND = 0xFF15181B.toInt()
    private const val PAPER = 0xFFFFFFFF.toInt()
    private const val INK = 0xFFC9D1D9.toInt()
    private const val MUTED = 0xFF8B95A1.toInt()
    private const val PILL = 0xD915181B.toInt()
    private const val FRAME_MS = 16L
    private const val NUMBER_MS = 3000L

    /**
     * How pages can be drawn on the surface here, or null when they can't (the pane is used): it takes
     * the permissions this build asks for, which come with the notebooks tab (an Android project
     * generated before them has none), and the car's API level (2 for dragging and zooming).
     */
    fun modeFor(cx: CarContext): Mode? {
      val asked = cx.askedPermissions()
      return when {
        CarAppPermission.ACCESS_SURFACE !in asked -> null
        CarAppPermission.NAVIGATION_TEMPLATES in asked && cx.carAppApiLevel >= 2 -> Mode.FULL
        CarAppPermission.MAP_TEMPLATES in asked && cx.carAppApiLevel >= 7 -> Mode.BESIDE
        else -> null
      }
    }
  }
}
