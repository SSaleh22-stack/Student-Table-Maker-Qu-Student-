package net.qustudent.widgets.car

import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import androidx.car.app.AppManager
import androidx.car.app.CarAppPermission
import androidx.car.app.CarContext
import androidx.car.app.SurfaceCallback
import androidx.car.app.SurfaceContainer
import java.io.File

/**
 * A notebook page drawn on the car's own surface, so it fills the screen at full height. Car templates
 * show a picture only beside rows (the pane) or as a tile; POI apps may also draw on the surface of
 * MapWithContentTemplate (car API level 7, permissions ACCESS_SURFACE and MAP_TEMPLATES, declared with
 * the notebooks tab by plugins/withCarApps.ts). The page goes in the part of the screen the car leaves
 * free beside its card (the visible area), with its number under it.
 *
 * Turning a page only draws again: the template stays the same, so it never counts towards the car's
 * limit of screens in a row.
 *
 * Calls from the car come on the main thread; a page picture is about 480 x 680, decoded there.
 */
internal class PageSurface(private val cx: CarContext, private val label: (Int, Int) -> String) : SurfaceCallback {
  private var container: SurfaceContainer? = null
  private var visible: Rect? = null
  private var files: List<File> = emptyList()
  private var index = 0
  private var page: Pair<String, Bitmap>? = null

  /** Starts drawing when the screen opens: false when the car refuses, and the pane is used instead. */
  fun attach(): Boolean = try {
    cx.getCarService(AppManager::class.java).setSurfaceCallback(this)
    true
  } catch (_: Exception) {
    false
  }

  fun detach() {
    try {
      cx.getCarService(AppManager::class.java).setSurfaceCallback(null)
    } catch (_: Exception) {
    }
    container = null
  }

  /** The page to show (`files` in page order), drawn now if the car has given its surface. */
  fun show(files: List<File>, index: Int) {
    this.files = files
    this.index = index
    draw()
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

  private fun draw() {
    val sc = container ?: return
    val surface = sc.surface ?: return
    if (!surface.isValid || sc.width <= 0 || sc.height <= 0) return
    val canvas = try {
      surface.lockCanvas(null)
    } catch (_: Exception) {
      null
    } ?: return
    try {
      paint(canvas, sc)
    } catch (_: Throwable) {
      // A page that can't be drawn leaves the plain background.
    } finally {
      try {
        surface.unlockCanvasAndPost(canvas)
      } catch (_: Exception) {
      }
    }
  }

  private fun paint(canvas: Canvas, sc: SurfaceContainer) {
    canvas.drawColor(BACKGROUND)
    val file = files.getOrNull(index) ?: return
    val bmp = bitmap(file) ?: return
    val dp = (if (sc.dpi > 0) sc.dpi else 160) / 160f
    // The visible area leaves out the car's card and buttons; before the car reports it, the whole surface.
    val area = visible?.takeIf { it.width() > 0 && it.height() > 0 && Rect(0, 0, sc.width, sc.height).contains(it) }
      ?: Rect(0, 0, sc.width, sc.height)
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
      val text = label(index + 1, files.size)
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

    /**
     * Whether pages can be drawn on the surface here: the car has API level 7 and this build asks for
     * both permissions (they come with the notebooks tab; an Android project generated before them has
     * neither, and keeps the pane).
     */
    fun supported(cx: CarContext): Boolean {
      if (cx.carAppApiLevel < 7) return false
      return try {
        val info = cx.packageManager.getPackageInfo(cx.packageName, PackageManager.GET_PERMISSIONS)
        val asked = info.requestedPermissions?.toSet() ?: emptySet()
        CarAppPermission.ACCESS_SURFACE in asked && CarAppPermission.MAP_TEMPLATES in asked
      } catch (_: Exception) {
        false
      }
    }
  }
}
