package net.qustudent.widgets.car

/**
 * Where a page lies on a screen it fills: as wide as the screen, read by dragging, and zoomed in with a
 * pinch, a double tap or the buttons. Plain numbers without Android, all in screen pixels.
 *
 * The page never leaves a gap at its sides. Up and down it stops at its own edges, plus `roomTop` and
 * `roomBottom`: the car's buttons lie over the page there while they show, so its first and last lines
 * can be dragged clear of them. A page shorter than the screen sits in the middle.
 */
internal class PageView {
  var zoom = 1f
    private set
  private var screenW = 0f
  private var screenH = 0f
  private var ratio = 0f
  private var roomTop = 0f
  private var roomBottom = 0f

  /** The point of the page at the screen's top left corner. */
  private var x = 0f
  private var y = 0f
  /** Opened and not moved yet: stays at its top whatever the sizes turn out to be. */
  private var untouched = true

  val ready: Boolean get() = screenW > 0 && screenH > 0 && ratio > 0
  val width: Float get() = screenW * zoom
  val height: Float get() = width * ratio
  val left: Float get() = -x
  val top: Float get() = -y

  /** The screen's size and what its buttons cover; a new size keeps the same part of the page in view. */
  fun screen(w: Int, h: Int, coveredTop: Int = 0, coveredBottom: Int = 0) {
    if (w <= 0 || h <= 0) return
    if (screenW > 0 && w.toFloat() != screenW) {
      x *= w / screenW
      y *= w / screenW
    }
    screenW = w.toFloat()
    screenH = h.toFloat()
    // Never more than a third of the screen, whatever the car reports.
    roomTop = coveredTop.toFloat().coerceIn(0f, screenH / 3)
    roomBottom = coveredBottom.toFloat().coerceIn(0f, screenH / 3)
    clamp()
  }

  /** The page's size, in any unit (only its shape counts). */
  fun page(w: Int, h: Int) {
    if (w <= 0 || h <= 0) return
    ratio = h.toFloat() / w
    clamp()
  }

  /** To the top of the page: another page opened. The zoom and the side stay, as in a PDF reader. */
  fun toTop() {
    untouched = true
    clamp()
  }

  /** A drag, as the car reports it: positive when the finger moved left or up. */
  fun drag(dx: Float, dy: Float) {
    if (!ready || !dx.isFinite() || !dy.isFinite()) return
    untouched = false
    x += dx
    y += dy
    clamp()
  }

  /** Zooms `k` times around a point of the screen; a negative one (the car doesn't know it) is the middle. */
  fun zoomBy(k: Float, focusX: Float = -1f, focusY: Float = -1f) {
    if (!ready || !k.isFinite() || k <= 0) return
    val fx = if (focusX >= 0) focusX else screenW / 2
    val fy = if (focusY >= 0) focusY else screenH / 2
    val to = (zoom * k).coerceIn(1f, MAX_ZOOM)
    val by = to / zoom
    if (by == 1f) return
    untouched = false
    zoom = to
    x = (x + fx) * by - fx
    y = (y + fy) * by - fy
    clamp()
  }

  private fun clamp() {
    if (!ready) return
    if (untouched) y = 0f
    x = x.coerceIn(0f, maxOf(0f, width - screenW))
    y = if (height <= screenH) (height - screenH) / 2 else y.coerceIn(-roomTop, height - screenH + roomBottom)
  }

  companion object {
    const val MAX_ZOOM = 4f
  }
}
