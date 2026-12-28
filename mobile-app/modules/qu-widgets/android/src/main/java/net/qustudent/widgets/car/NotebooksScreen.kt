package net.qustudent.widgets.car

import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.GridItem
import androidx.car.app.model.GridTemplate
import androidx.car.app.model.ItemList
import androidx.car.app.model.MessageTemplate
import androidx.car.app.model.Pane
import androidx.car.app.model.PaneTemplate
import androidx.car.app.model.ParkedOnlyOnClickListener
import androidx.car.app.model.Template
import androidx.car.app.navigation.model.MapWithContentTemplate
import androidx.car.app.navigation.model.NavigationTemplate
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import net.qustudent.widgets.R
import net.qustudent.widgets.Snapshot
import net.qustudent.widgets.WidgetStore
import java.io.File
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * The Notebooks tab (المذكرات, idea 17): the notebooks changed last, read only. A notebook opens its
 * pages, a page opens large with Previous and Next. Opening anything works only while parked
 * (ParkedOnlyOnClickListener: while driving the car shows its own message).
 *
 * On only when app.json turns it on (withCarApps carNotebooks): Google's rules for places apps
 * allow no pictures other than icons, so it can be switched off if the car review objects.
 *
 * The pictures are files the app saves in its documents (src/notebook/export/carPages.ts):
 * notebooks/<id>/thumbs/cover.png and notebooks/<id>/car/<n>.png (<n>.jpg when pages fill the screen).
 */
internal object NotebooksContent {
  fun build(screen: Screen, snap: Snapshot?, now: LocalDateTime, c: CarTxt): Template {
    val cx = screen.carContext
    // No `car` part: written by an app version that doesn't send the car its notebooks (see CalendarContent).
    val car = snap?.car ?: return messageTemplate(cx, c, c.openAppForNotebooks, R.drawable.qw_car_book)
    val list = car.notebooks
    if (list.isEmpty()) return messageTemplate(cx, c, c.noNotebooks, R.drawable.qw_car_book)
    val today = now.toLocalDate()
    val items = ItemList.Builder()
    for (nb in list.take(cx.gridLimit())) {
      val cover = CarArt.fileImage(coverFile(cx, nb.id), CarArt.GRID_IMAGE) ?: CarArt.icon(cx, R.drawable.qw_car_book, CarArt.color(TEAL))
      items.addItem(
        GridItem.Builder()
          .setTitle(c.d(nb.title.ifEmpty { "—" }))
          .setText(c.d(listOf(c.pages(nb.pages), c.whenChanged(nb.updated, today)).filter { it.isNotEmpty() }.joinToString(" · ")))
          .setImage(cover, GridItem.IMAGE_TYPE_LARGE)
          .setOnClickListener(ParkedOnlyOnClickListener.create { screen.screenManager.push(NotebookPagesScreen(cx, nb)) })
          .build(),
      )
    }
    return GridTemplate.Builder().setSingleList(items.build()).build()
  }

  fun coverFile(cx: CarContext, id: String) = File(cx.filesDir, "notebooks/$id/thumbs/cover.png")

  /**
   * The page pictures the app saved for the car, in page order ("1.png", "2.png", …, or .jpg for the
   * wide ones). While the app replaces one kind with the other a page has both: the newer one counts.
   */
  fun pageFiles(cx: CarContext, id: String): List<File> =
    (File(cx.filesDir, "notebooks/$id/car").listFiles { f -> f.isFile && (f.extension == "png" || f.extension == "jpg") } ?: emptyArray())
      .groupBy { it.nameWithoutExtension.toIntOrNull() ?: Int.MAX_VALUE }
      .toSortedMap()
      .values
      .map { same -> same.maxBy { it.lastModified() } }
}

/**
 * Whether the app should save page pictures for the car: the notebooks tab is on (app.json) and the
 * car screen has been opened on this phone (HomeScreen marks it), so phones that never meet a car
 * spend no time or space on them.
 */
object CarNotebooksFlag {
  private const val PREFS = "qu_widgets"
  private const val SEEN = "carNotebooksSeen"

  fun markSeen(c: android.content.Context) {
    c.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean(SEEN, true).apply()
  }

  /** Pixels across a page picture: more when pages fill the car's screen, so they stay sharp zoomed in. */
  fun pageWidth(c: android.content.Context): Int = try {
    val asked = c.packageManager.getPackageInfo(c.packageName, android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions
    if (asked != null && androidx.car.app.CarAppPermission.NAVIGATION_TEMPLATES in asked) FULL_WIDTH else CarArt.PAGE_IMAGE
  } catch (_: Exception) {
    CarArt.PAGE_IMAGE
  }

  private const val FULL_WIDTH = 1200

  fun wanted(c: android.content.Context): Boolean = try {
    val info = c.packageManager.getApplicationInfo(c.packageName, android.content.pm.PackageManager.GET_META_DATA)
    val on = info.metaData?.getBoolean("net.qustudent.car.notebooks", false) ?: false
    on && c.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getBoolean(SEEN, false)
  } catch (_: Exception) {
    false
  }
}

/** A notebook's pages as a grid. */
internal class NotebookPagesScreen(carContext: CarContext, private val nb: CarNotebook) : Screen(carContext) {
  override fun onGetTemplate(): Template {
    val c = CarTxt(WidgetStore.load(carContext)?.ar ?: true)
    val title = "${nb.title} · ${c.pages(nb.pages)}"
    val files = NotebooksContent.pageFiles(carContext, nb.id)
    if (files.isEmpty()) return messageTemplate(carContext, c, c.noPageImages, R.drawable.qw_car_book, standalone = title, back = true)
    val items = ItemList.Builder()
    files.take(carContext.gridLimit()).forEachIndexed { i, f ->
      val image = CarArt.fileImage(f, CarArt.GRID_IMAGE) ?: CarArt.icon(carContext, R.drawable.qw_car_notes, CarArt.color(TEAL))
      items.addItem(
        GridItem.Builder()
          .setTitle(c.d(c.page(i + 1)))
          .setImage(image, GridItem.IMAGE_TYPE_LARGE)
          .setOnClickListener(ParkedOnlyOnClickListener.create { screenManager.push(NotebookPageScreen(carContext, nb, i)) })
          .build(),
      )
    }
    @Suppress("DEPRECATION")
    return GridTemplate.Builder().setTitle(c.d(title)).setHeaderAction(Action.BACK).setSingleList(items.build()).build()
  }
}

/**
 * One page with Previous and Next. Read only.
 *
 * The page is drawn on the screen itself where the build and the car allow it (PageSurface): filling it
 * with nothing on it, or at full height beside a small card with the buttons. Other cars get a pane: the
 * page as its side picture.
 */
internal class NotebookPageScreen(carContext: CarContext, private val nb: CarNotebook, private var index: Int) : Screen(carContext) {
  private val c = CarTxt(WidgetStore.load(carContext)?.ar ?: true)
  private var surface: PageSurface? = PageSurface.modeFor(carContext)?.let { PageSurface(carContext, c, it) }
  /** Only for a page that fills the screen: it hides while the car moves. */
  private val motion: CarMotion? =
    if (surface?.mode == PageSurface.Mode.FULL) CarMotion(carContext) { surface?.hidden = it } else null

  init {
    lifecycle.addObserver(object : DefaultLifecycleObserver {
      override fun onCreate(owner: LifecycleOwner) {
        if (surface?.attach() == false) surface = null
        if (surface != null) motion?.askOnce(c)
      }

      override fun onStart(owner: LifecycleOwner) {
        motion?.start()
      }

      override fun onStop(owner: LifecycleOwner) {
        motion?.stop()
      }

      override fun onDestroy(owner: LifecycleOwner) {
        surface?.detach()
      }
    })
  }

  override fun onGetTemplate(): Template {
    val files = NotebooksContent.pageFiles(carContext, nb.id)
    if (files.isEmpty()) return messageTemplate(carContext, c, c.noPageImages, R.drawable.qw_car_book, standalone = nb.title.ifEmpty { "—" }, back = true)
    index = index.coerceIn(0, files.size - 1)
    surface?.let { return if (it.mode == PageSurface.Mode.FULL) fullScreen(it, files) else besideCard(it, files) }
    val teal = CarArt.color(TEAL)
    val pane = Pane.Builder()
      .addRow(paneRow(c, c.pageOf(index + 1, files.size), listOfNotNull(nb.code, c.viewOnly).joinToString(" · "), CarArt.icon(carContext, R.drawable.qw_car_book, teal)))
      .addRow(paneRow(c, c.lastChanged, c.whenChanged(nb.updated, LocalDate.now()), CarArt.icon(carContext, R.drawable.qw_car_clock, teal)))
    if (carContext.carAppApiLevel >= 4) {
      CarArt.fileImage(files[index], CarArt.PAGE_IMAGE)?.let { pane.setImage(it) }
    }
    pageActions(next = index + 1 < files.size, previous = index > 0, { index++; invalidate() }, { index--; invalidate() }).forEach { pane.addAction(it) }
    @Suppress("DEPRECATION")
    return PaneTemplate.Builder(pane.build()).setTitle(c.d(nb.title.ifEmpty { "—" })).setHeaderAction(Action.BACK).build()
  }

  /** Turns a page on the surface; at the first or last page only says so. The template stays as it is. */
  private fun turn(s: PageSurface, step: Int) {
    val now = NotebooksContent.pageFiles(carContext, nb.id)
    val to = index + step
    if (to in now.indices) {
      index = to
      s.show(now, index)
    } else {
      CarToast.makeText(carContext, c.d(if (step > 0) c.lastPage else c.firstPage), CarToast.LENGTH_SHORT).show()
    }
  }

  /**
   * The page alone, from side to side. The car's buttons lie over it (next, previous and close at the
   * top, + and − at the side) and hide after a few seconds; a touch brings them back. The car passes on
   * drags and pinches only when the side buttons include Action.PAN, which touch screens don't show.
   */
  private fun fullScreen(s: PageSurface, files: List<File>): Template {
    s.show(files, index)
    val strip = ActionStrip.Builder()
    if (files.size > 1) pageActions(next = true, previous = true, { turn(s, 1) }, { turn(s, -1) }, iconsOnly = true).forEach { strip.addAction(it) }
    strip.addAction(iconAction(R.drawable.qw_car_close) { screenManager.pop() })
    val side = ActionStrip.Builder()
      .addAction(Action.PAN)
      .addAction(iconAction(R.drawable.qw_car_plus) { s.zoom(ZOOM_STEP) })
      .addAction(iconAction(R.drawable.qw_car_minus) { s.zoom(1 / ZOOM_STEP) })
    return NavigationTemplate.Builder().setActionStrip(strip.build()).setMapActionStrip(side.build()).build()
  }

  private fun iconAction(icon: Int, onClick: () -> Unit): Action =
    Action.Builder().setIcon(CarArt.icon(carContext, icon)).setOnClickListener { onClick() }.build()

  /**
   * The page beside a card with the notebook, Previous and Next. Both buttons stay (at the first or last
   * page they only say so), so turning pages never changes the template.
   */
  private fun besideCard(s: PageSurface, files: List<File>): Template {
    s.show(files, index)
    val card = MessageTemplate.Builder(c.d(listOfNotNull(nb.code, c.viewOnly).joinToString(" · ")))
    if (files.size > 1) pageActions(next = true, previous = true, { turn(s, 1) }, { turn(s, -1) }).forEach { card.addAction(it) }
    @Suppress("DEPRECATION")
    card.setTitle(c.d(nb.title.ifEmpty { "—" })).setHeaderAction(Action.BACK)
    return MapWithContentTemplate.Builder().setContentTemplate(card.build()).build()
  }

  /** Previous and Next, opened only while parked, in the order the car lays them out. */
  private fun pageActions(next: Boolean, previous: Boolean, onNext: () -> Unit, onPrevious: () -> Unit, iconsOnly: Boolean = false): List<Action> {
    // Arabic pages turn to the left: "Next" points left there and sits on the left, "Previous" on the
    // right. The car lays the buttons out in its own direction (the phone's language), first one first.
    val nextIcon = if (c.ar) R.drawable.qw_car_chevron_left else R.drawable.qw_car_chevron_right
    val prevIcon = if (c.ar) R.drawable.qw_car_chevron_right else R.drawable.qw_car_chevron_left
    val actions = mutableListOf<Action>()
    if (next) {
      val b = Action.Builder()
        .setIcon(CarArt.icon(carContext, nextIcon))
        .setOnClickListener(ParkedOnlyOnClickListener.create { onNext() })
      if (!iconsOnly) {
        b.setTitle(c.d(c.next))
        if (carContext.carAppApiLevel >= 4) b.setFlags(Action.FLAG_PRIMARY)
      }
      actions += b.build()
    }
    if (previous) {
      val b = Action.Builder()
        .setIcon(CarArt.icon(carContext, prevIcon))
        .setOnClickListener(ParkedOnlyOnClickListener.create { onPrevious() })
      if (!iconsOnly) b.setTitle(c.d(c.previous))
      actions += b.build()
    }
    // Next first when the car's first button is on Next's side: the left for Arabic on a left-to-right car.
    if (c.ar == carRtl()) actions.reverse()
    return actions
  }

  private companion object {
    /** One press of + or −. */
    const val ZOOM_STEP = 1.4f
  }
}
