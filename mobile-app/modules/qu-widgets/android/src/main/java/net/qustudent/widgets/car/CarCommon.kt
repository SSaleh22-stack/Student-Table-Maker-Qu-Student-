package net.qustudent.widgets.car

import android.app.ActivityOptions
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.view.Display
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.constraints.ConstraintManager
import androidx.car.app.model.Action
import androidx.car.app.model.CarColor
import androidx.car.app.model.CarIcon
import androidx.car.app.model.CarIconSpan
import androidx.car.app.model.ForegroundCarColorSpan
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.MessageTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.SectionedItemList
import androidx.car.app.model.Template
import net.qustudent.widgets.R
import net.qustudent.widgets.Ticker
import net.qustudent.widgets.WTask
import net.qustudent.widgets.WidgetStore
import net.qustudent.widgets.cancelReminders
import java.net.URLDecoder

/** Teal, the app's accent, for icons on dark car screens. */
internal const val TEAL = 0xFF3CC4DAL

/** A list section: its title and rows. */
internal class Section(val title: CharSequence, val rows: MutableList<Row> = mutableListOf())

/** How many rows a list may show here (fewer while driving), and the same for grids and panes. */
internal fun CarContext.limit(type: Int, fallback: Int): Int = try {
  if (carAppApiLevel >= 2) getCarService(ConstraintManager::class.java).getContentLimit(type) else fallback
} catch (_: Exception) {
  fallback
}

internal fun CarContext.listLimit() = limit(ConstraintManager.CONTENT_LIMIT_TYPE_LIST, 6)
internal fun CarContext.gridLimit() = limit(ConstraintManager.CONTENT_LIMIT_TYPE_GRID, 6)
internal fun CarContext.paneLimit() = limit(ConstraintManager.CONTENT_LIMIT_TYPE_PANE, 4)

/** Text in one of the car's standard colours (the host may adjust it for contrast). */
internal fun colored(s: CharSequence, color: CarColor?): CharSequence {
  if (color == null || s.isEmpty()) return s
  val b = SpannableStringBuilder(s)
  b.setSpan(ForegroundCarColorSpan.create(color), 0, b.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
  return b
}

/**
 * Text with a small icon before it (before = on the right in Arabic). Hosts below car API level 5
 * draw the placeholder as text, so the icon is left out there.
 */
internal fun withIcon(c: CarContext, icon: CarIcon?, s: CharSequence): CharSequence {
  if (icon == null || c.carAppApiLevel < 5) return s
  val b = SpannableStringBuilder(" ")
  b.setSpan(CarIconSpan.create(icon, CarIconSpan.ALIGN_CENTER), 0, 1, Spanned.SPAN_INCLUSIVE_EXCLUSIVE)
  b.append(' ').append(s)
  return b
}

/** Sections as a list; titles and header action only outside a tab. */
internal fun listTemplate(sections: List<Section>, txt: CarTxt, standalone: String? = null, back: Boolean = false): Template {
  val b = ListTemplate.Builder()
  for (s in sections.filter { it.rows.isNotEmpty() }) {
    val items = ItemList.Builder()
    s.rows.forEach { items.addItem(it) }
    b.addSectionedList(SectionedItemList.create(items.build(), txt.d(s.title)))
  }
  if (standalone != null) {
    @Suppress("DEPRECATION") // setTitle/setHeaderAction keep working on car API level 1 hosts
    b.setTitle(txt.d(standalone)).setHeaderAction(if (back) Action.BACK else Action.APP_ICON)
  }
  return b.build()
}

/** A message with an icon; titles and header action only outside a tab. */
internal fun messageTemplate(c: CarContext, txt: CarTxt, text: String, icon: Int, tint: Long = TEAL, standalone: String? = null, back: Boolean = false): Template {
  // One isolate per line: a line break ends an isolate's paragraph.
  val b = MessageTemplate.Builder(text.split('\n').joinToString("\n") { txt.d(it) })
    .setIcon(CarArt.icon(c, icon, CarArt.color(tint)))
  if (standalone != null) {
    @Suppress("DEPRECATION")
    b.setTitle(txt.d(standalone)).setHeaderAction(if (back) Action.BACK else Action.APP_ICON)
  }
  return b.build()
}

/** Keeps the first rows within `limit`, dropping the ones `optional` marks first (free time, for one). */
internal fun fit(sections: List<Section>, limit: Int, optional: (Row) -> Boolean = { false }): List<Section> {
  var count = sections.sumOf { it.rows.size }
  if (count > limit) {
    for (s in sections.asReversed()) {
      val rows = s.rows.listIterator(s.rows.size)
      while (count > limit && rows.hasPrevious()) {
        if (optional(rows.previous())) {
          rows.remove()
          count--
        }
      }
    }
  }
  var room = limit
  for (s in sections) {
    while (s.rows.size > room) s.rows.removeAt(s.rows.size - 1)
    room -= s.rows.size
  }
  return sections
}

/** Hands the building to the car's navigation app as a search ("جامعة القصيم مبنى 5"). */
internal fun navigate(c: CarContext, room: String, txt: CarTxt) {
  val uri = Uri.parse("geo:0,0?q=" + Uri.encode(placeQuery(room)))
  try {
    c.startCarApp(Intent(CarContext.ACTION_NAVIGATE, uri))
  } catch (_: Exception) {
    CarToast.makeText(c, txt.d(txt.cantNavigate), CarToast.LENGTH_LONG).show()
  }
}

/**
 * A request to navigate that the car sent to this app. Android Auto sends them to the navigation app
 * opened last, and a build with full-screen notebook pages counts as one (plugins/withCarApps.ts), so
 * its own arrow on a lecture, or a voice command, can come back here. Google Maps on the phone takes
 * it over, and guides on the car's screen; a line says what to do if the phone doesn't let it open.
 */
internal fun passToMaps(c: CarContext, request: Uri?, txt: CarTxt) {
  val place = navigationTarget(request?.encodedSchemeSpecificPart) ?: return
  try {
    c.startActivity(
      Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=" + Uri.encode(place)))
        .setPackage("com.google.android.apps.maps")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      // On the phone's screen: this context belongs to the car's.
      ActivityOptions.makeBasic().setLaunchDisplayId(Display.DEFAULT_DISPLAY).toBundle(),
    )
  } catch (_: Exception) {
  }
  CarToast.makeText(c, txt.d(txt.openMaps), CarToast.LENGTH_LONG).show()
}

/** The place in a "geo:" request, after its scheme: "0,0?q=a+place" → "a place"; "26.3,43.7" → itself. */
internal fun navigationTarget(geo: String?): String? {
  if (geo.isNullOrBlank()) return null
  val q = geo.substringAfter('?', "").split('&').firstOrNull { it.startsWith("q=") }?.removePrefix("q=")
  val place = try {
    URLDecoder.decode(if (q.isNullOrBlank()) geo.substringBefore('?') else q, "UTF-8").trim()
  } catch (_: Exception) {
    return null
  }
  return place.takeIf { it.isNotEmpty() && it != "0,0" }
}

/** The permissions this build's manifest asks for (the car screens' switches: plugins/withCarApps.ts). */
internal fun CarContext.askedPermissions(): Set<String> = try {
  packageManager.getPackageInfo(packageName, PackageManager.GET_PERMISSIONS).requestedPermissions?.toSet() ?: emptySet()
} catch (_: Exception) {
  emptySet()
}

/**
 * What the maps app searches for: the university and the building, without the room number when the
 * room is written the app's way ("مبنى 5 · 201" → "جامعة القصيم مبنى 5"). Other formats are kept whole.
 */
internal fun placeQuery(room: String): String {
  val building = room.substringBefore('·').trim().ifEmpty { room.trim() }
  return "جامعة القصيم $building"
}

/** The notebooks tab is on (app.json withCarApps carNotebooks, as manifest meta-data). */
internal fun CarContext.notebooksOn(): Boolean = try {
  val info = packageManager.getApplicationInfo(packageName, PackageManager.GET_META_DATA)
  info.metaData?.getBoolean("net.qustudent.car.notebooks", false) ?: false
} catch (_: Exception) {
  false
}

/**
 * Ticking tasks off in the car: the tick goes into the widgets' queue (the app applies it the next
 * time it opens, as for a tick on the widget), a finished task's reminder is cancelled, and the
 * widgets are redrawn. Ticked tasks stay on screen as "done" until the car screen closes, so a
 * second tap can undo one (not a repeating one: it has already moved to its next date).
 */
internal class TaskTicks(private val c: CarContext, private val redraw: () -> Unit) {
  /** Tasks ticked in this car session, as they were before the tick */
  val ticked = linkedMapOf<String, WTask>()

  fun toggle(t: WTask, txt: CarTxt) {
    if (ticked.containsKey(t.id)) {
      if (t.repeat != "none") return
      WidgetStore.addPending(c, t.id, false, t.date)
      ticked.remove(t.id)
      CarToast.makeText(c, txt.d(txt.reopened), CarToast.LENGTH_SHORT).show()
    } else {
      WidgetStore.addPending(c, t.id, true, t.date)
      val repeats = t.repeat != "none" && t.date != null
      cancelReminders(c, if (repeats) listOf("task-${t.id}-snooze") else listOf("task-${t.id}", "task-${t.id}-snooze"))
      ticked[t.id] = t
      CarToast.makeText(c, txt.d(txt.doneToast(t.title)), CarToast.LENGTH_SHORT).show()
    }
    Ticker.refresh(c)
    redraw()
  }
}

/** The icon and colour of a calendar event's kind (the app's calendar uses the same kinds). */
internal fun eventLook(kind: String, closing: Boolean): Pair<Int, Long> = when {
  closing -> R.drawable.qw_car_clock to 0xFFE5484DL
  kind == "holiday" -> R.drawable.qw_car_sun to 0xFF22A06BL
  kind == "exam" -> R.drawable.qw_car_assignment to 0xFFD97706L
  kind == "reg" -> R.drawable.qw_car_swap to 0xFF3B82F6L
  kind == "deadline" -> R.drawable.qw_car_clock to 0xFFF59E0BL
  else -> R.drawable.qw_car_school to 0xFF0E8FA6L
}
