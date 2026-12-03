package net.qustudent.widgets.car

import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.Screen
import androidx.car.app.constraints.ConstraintManager
import androidx.car.app.model.Action
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.MessageTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.SectionedItemList
import androidx.car.app.model.Template
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import net.qustudent.widgets.LState
import net.qustudent.widgets.Lecture
import net.qustudent.widgets.Snapshot
import net.qustudent.widgets.Txt
import net.qustudent.widgets.WidgetStore
import net.qustudent.widgets.lecturesOn
import net.qustudent.widgets.nextRefresh
import net.qustudent.widgets.nextStudyDay
import net.qustudent.widgets.today
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * The one screen of the Android Auto app: today's lectures (or the next study day's, once today's are
 * over), each with its time and room. Tapping a lecture that has a room starts navigation to its
 * building. The title never changes, so a redraw counts as a refresh of the same screen.
 */
class LecturesScreen(carContext: CarContext) : Screen(carContext), DefaultLifecycleObserver {
  private val handler = Handler(Looper.getMainLooper())
  private val redraw = Runnable { invalidate() }

  // Kept as a field: SharedPreferences only holds its listeners weakly.
  private val onSnapshot = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> invalidate() }

  init {
    lifecycle.addObserver(this)
  }

  override fun onStart(owner: LifecycleOwner) {
    WidgetStore.listen(carContext, onSnapshot)
  }

  override fun onStop(owner: LifecycleOwner) {
    WidgetStore.unlisten(carContext, onSnapshot)
    handler.removeCallbacks(redraw)
  }

  override fun onGetTemplate(): Template {
    val snap = WidgetStore.load(carContext)
    val now = LocalDateTime.now()
    val c = CarTxt(snap?.ar ?: true)
    scheduleRedraw(snap, now)

    if (snap == null || !snap.hasTimetable) return message(c, c.x.addTimetable)

    val today = snap.today(now)
    if (today.any { it.state != LState.DONE }) {
      return list(c, c.x.today, today.map { it.lecture to it.state })
    }
    val (day, _) = snap.nextStudyDay(now) ?: return message(c, c.noneSoon)
    return list(c, c.dayHeader(day, now.toLocalDate()), snap.lecturesOn(day).map { it to LState.LATER })
  }

  /** Redraws when a lecture starts or ends (its label changes) or at midnight. */
  private fun scheduleRedraw(snap: Snapshot?, now: LocalDateTime) {
    handler.removeCallbacks(redraw)
    val wait = Duration.between(now, nextRefresh(snap, now, minutes = false)).toMillis()
    handler.postDelayed(redraw, wait.coerceIn(1_000L, 24 * 60 * 60 * 1_000L))
  }

  private fun list(c: CarTxt, header: String, lectures: List<Pair<Lecture, LState>>): Template {
    // Hosts show a limited number of rows: lectures that are over give way first.
    val limit = rowLimit()
    val shown = if (lectures.size <= limit) lectures else {
      val over = lectures.count { it.second == LState.DONE }
      lectures.drop(minOf(over, lectures.size - limit)).take(limit)
    }

    val items = ItemList.Builder()
    for ((l, state) in shown) {
      val row = Row.Builder().setTitle(l.name.ifEmpty { l.code })
      row.addText(listOf(c.x.range(l.start, l.end), l.room).filter { it.isNotEmpty() }.joinToString(" · "))
      c.state(state)?.let { row.addText(it) }
      if (l.room.isNotEmpty()) row.setOnClickListener { navigate(c, l) }
      items.addItem(row.build())
    }

    @Suppress("DEPRECATION") // setTitle/setHeaderAction keep working on car API level 1 hosts
    return ListTemplate.Builder()
      .setTitle(c.title)
      .setHeaderAction(Action.APP_ICON)
      .addSectionedList(SectionedItemList.create(items.build(), header))
      .build()
  }

  private fun message(c: CarTxt, text: String): Template {
    @Suppress("DEPRECATION")
    return MessageTemplate.Builder(text)
      .setTitle(c.title)
      .setHeaderAction(Action.APP_ICON)
      .build()
  }

  private fun rowLimit(): Int = try {
    if (carContext.carAppApiLevel >= 2) {
      carContext.getCarService(ConstraintManager::class.java)
        .getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_LIST)
    } else {
      DEFAULT_ROWS
    }
  } catch (_: Exception) {
    DEFAULT_ROWS
  }

  /** Hands the building to the car's navigation app as a search ("جامعة القصيم مبنى 5"). */
  private fun navigate(c: CarTxt, l: Lecture) {
    val uri = Uri.parse("geo:0,0?q=" + Uri.encode(placeQuery(l.room)))
    try {
      carContext.startCarApp(Intent(CarContext.ACTION_NAVIGATE, uri))
    } catch (_: Exception) {
      CarToast.makeText(carContext, c.cantNavigate, CarToast.LENGTH_LONG).show()
    }
  }

  private companion object {
    const val DEFAULT_ROWS = 6
  }
}

/**
 * What the maps app searches for: the university and the building, without the room number when the
 * room is written the app's way ("مبنى 5 · 201" → "جامعة القصيم مبنى 5"). Other formats are kept whole.
 */
internal fun placeQuery(room: String): String {
  val building = room.substringBefore('·').trim().ifEmpty { room.trim() }
  return "جامعة القصيم $building"
}

/** Car screen text in the app's language, on top of the widgets' (Txt). */
internal class CarTxt(ar: Boolean) {
  val x = Txt(ar)
  private val isAr = ar
  private fun t(a: String, e: String) = if (isAr) a else e

  val title get() = t("محاضراتي", "My lectures")
  val next get() = t("التالية", "Next")
  val ended get() = t("انتهت", "Ended")
  val noneSoon get() = t("لا محاضرات في الأسبوعين القادمين", "No lectures in the next two weeks")
  val cantNavigate get() = t("تعذّر بدء الملاحة", "Couldn't start navigation")

  fun state(s: LState): String? = when (s) {
    LState.NOW -> x.now
    LState.NEXT -> next
    LState.DONE -> ended
    LState.LATER -> null
  }

  /** "غدًا" / "الأحد · 7 ديسمبر" */
  fun dayHeader(d: LocalDate, today: LocalDate): String =
    if (d == today.plusDays(1)) x.tomorrow else "${x.dayName(net.qustudent.widgets.dayKey(d))} · ${x.date(d)}"
}
