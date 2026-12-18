package net.qustudent.widgets.car

import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.CarColor
import androidx.car.app.model.Pane
import androidx.car.app.model.PaneTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import net.qustudent.widgets.DayLecture
import net.qustudent.widgets.LState
import net.qustudent.widgets.Lecture
import net.qustudent.widgets.R
import net.qustudent.widgets.Snapshot
import net.qustudent.widgets.WidgetStore
import net.qustudent.widgets.isNoClassDay
import net.qustudent.widgets.lecturesOn
import net.qustudent.widgets.minutesUntil
import net.qustudent.widgets.nextRefresh
import net.qustudent.widgets.nextStudyDay
import net.qustudent.widgets.taskList
import net.qustudent.widgets.today
import java.time.Duration
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/** Free time this long or longer between two lectures gets its own row (idea 4). */
private const val MIN_GAP = 30

/**
 * The Lectures tab: today's lectures (the one on now, then the rest of the day), or the next study
 * day's once today's are over. During the final exams each course with its exam period, and on a
 * holiday its name and when classes resume. A tap opens the lecture's details; the arrow on a row
 * starts navigation to its building.
 */
internal object LecturesContent {
  fun build(screen: Screen, snap: Snapshot?, now: LocalDateTime, c: CarTxt, standalone: Boolean): Template {
    val cx = screen.carContext
    val title = if (standalone) c.title else null
    if (snap == null || !snap.hasTimetable) {
      return messageTemplate(cx, c, c.x.addTimetable, R.drawable.qw_car_school, standalone = title)
    }
    val today = now.toLocalDate()
    val limit = cx.listLimit()
    val car = snap.car

    // The final exams (idea 13): lectures have stopped; the portal gives each course an exam period.
    car?.events?.firstOrNull { it.kind == "exam" && it.isOn(today) }?.let { exams ->
      return listTemplate(fit(listOf(examSection(cx, snap, exams, c)), limit), c, title)
    }

    // A holiday (idea 12): its name and when classes resume.
    if (snap.isNoClassDay(today)) {
      // The latest holiday that began within today's no-class stretch (not an older one: the weeks
      // after classes end must not show the last holiday's name).
      val from = snap.noClass.firstOrNull { today.toString() >= it.from && (it.to == null || today.toString() <= it.to) }?.from
      val holiday = car?.events
        ?.filter { it.kind == "holiday" && !it.start.isAfter(today) && from != null && it.start.toString() >= from }
        ?.maxByOrNull { it.start }
      if (holiday != null) {
        val back = snap.nextStudyDay(now)?.first
        val text = if (back != null) "${holiday.title}\n${c.backOn(back, ChronoUnit.DAYS.between(today, back))}" else holiday.title
        return messageTemplate(cx, c, text, R.drawable.qw_car_sun, 0xFF4ADE80L, standalone = title)
      }
    }

    val day = snap.today(now)
    if (day.any { it.state != LState.DONE }) return listTemplate(todaySections(screen, snap, day, now, c, limit), c, title)

    val next = snap.nextStudyDay(now)?.first ?: return messageTemplate(cx, c, c.noneSoon, R.drawable.qw_car_school, standalone = title)
    val rows = snap.lecturesOn(next).map { lectureRow(screen, snap, it, c, c.sectionOf(it.kind, it.section), null) }
    return listTemplate(fit(listOf(Section(c.dayHeader(next, today), rows.toMutableList())), limit), c, title)
  }

  /** Today: the lecture on now ("الآن · المحاضرة 2 من 4"), then the rest with free time between them. */
  private fun todaySections(screen: Screen, snap: Snapshot, day: List<DayLecture>, now: LocalDateTime, c: CarTxt, limit: Int): List<Section> {
    val cx = screen.carContext
    val onNow = day.indexOfFirst { it.state == LState.NOW }
    val ahead = day.filter { it.state == LState.NEXT || it.state == LState.LATER }
    val gaps = mutableListOf<Row>()
    val sections = mutableListOf<Section>()
    if (onNow >= 0) {
      val l = day[onNow].lecture
      sections += Section(c.nowOf(onNow + 1, day.size), mutableListOf(lectureRow(screen, snap, l, c, c.onNow(minutesUntil(now, l.end)), CarColor.GREEN)))
    }
    if (ahead.isNotEmpty()) {
      val s = Section(c.later(ahead.size, ahead.maxOf { it.lecture.end }))
      var prevEnd: Int? = if (onNow >= 0) day[onNow].lecture.end else null
      for (d in ahead) {
        val l = d.lecture
        val gapFrom = prevEnd
        if (gapFrom != null && l.start - gapFrom >= MIN_GAP) {
          val g = gapRow(cx, gapFrom, l.start, c)
          gaps += g
          s.rows += g
        }
        val next = d.state == LState.NEXT
        val line2 = if (next) c.nextIn(minutesUntil(now, l.start)) else c.sectionOf(l.kind, l.section)
        s.rows += lectureRow(screen, snap, l, c, line2, if (next) CarColor.BLUE else null)
        prevEnd = maxOf(prevEnd ?: 0, l.end)
      }
      sections += s
    }
    // Free-time rows give way first when the car shows only a few rows.
    return fit(sections, limit) { r -> gaps.any { it === r } }
  }

  private fun gapRow(cx: CarContext, from: Int, to: Int, c: CarTxt): Row =
    Row.Builder()
      .setTitle(c.d(c.free(to - from)))
      .addText(c.d(c.x.range(from, to)))
      .setImage(CarArt.icon(cx, R.drawable.qw_car_clock, CarArt.color(0xFF8A9099L)), Row.IMAGE_TYPE_SMALL)
      .build()

  /** A lecture: its tile, the time and room (with a lab or lecture icon), and a second line. */
  fun lectureRow(screen: Screen, snap: Snapshot, l: Lecture, c: CarTxt, line2: String?, line2Color: CarColor?): Row {
    val cx = screen.carContext
    val r = Row.Builder().setTitle(c.d(l.name.ifEmpty { l.code }))
    val line1 = listOf(c.x.range(l.start, l.end), l.room).filter { it.isNotEmpty() }.joinToString(" · ")
    val kind = CarArt.icon(cx, if (l.lab) R.drawable.qw_car_science else R.drawable.qw_car_book, CarArt.color(0xFFBDC1C6L))
    r.addText(c.d(withIcon(cx, kind, line1)))
    if (!line2.isNullOrEmpty()) r.addText(c.d(colored(line2, line2Color)))
    r.setImage(CarArt.courseTile(l.code, l.bg, l.text), Row.IMAGE_TYPE_LARGE)
    r.setOnClickListener { screen.screenManager.push(LectureDetailsScreen(cx, l)) }
    if (l.room.isNotEmpty() && cx.carAppApiLevel >= 6) {
      r.addAction(
        Action.Builder()
          .setIcon(CarArt.icon(cx, R.drawable.qw_car_nav, CarArt.color(TEAL)))
          .setOnClickListener { navigate(cx, l.room, CarTxt(snap.ar)) }
          .build(),
      )
    }
    return r.build()
  }

  /** "الاختبارات النهائية · حتى الخميس 7 يناير": each course once, by exam period. */
  private fun examSection(cx: CarContext, snap: Snapshot, exams: CarEvent, c: CarTxt): Section {
    val courses = snap.lectures.groupBy { it.code }.values
      .map { group -> group.firstOrNull { it.exam != null } ?: group.first() }
      .sortedWith(compareBy({ it.exam?.toIntOrNull() ?: Int.MAX_VALUE }, { it.name }))
    val rows = courses.map { l ->
      Row.Builder()
        .setTitle(c.d(l.name.ifEmpty { l.code }))
        .addText(c.d(colored(l.exam?.let { c.examPeriod(it) } ?: c.noExamPeriod, if (l.exam != null) CarColor.YELLOW else null)))
        .also { r -> c.sectionOf(l.kind, l.section).takeIf { it.isNotEmpty() }?.let { r.addText(c.d(it)) } }
        .setImage(CarArt.courseTile(l.code, l.bg, l.text), Row.IMAGE_TYPE_LARGE)
        .build()
    }
    return Section(c.examsUntil(exams.title, exams.end ?: exams.start), rows.toMutableList())
  }
}

/**
 * A lecture's details: its time and state, the room and instructor, its absences (from the app's
 * absence calculator) and the tasks due for the course, with Navigate and the course's tasks.
 */
internal class LectureDetailsScreen(carContext: CarContext, private val l: Lecture) : Screen(carContext) {
  override fun onGetTemplate(): Template {
    val snap = WidgetStore.load(carContext)
    val c = CarTxt(snap?.ar ?: true)
    val now = LocalDateTime.now()
    val teal = CarArt.color(TEAL)
    val state = snap?.today(now)?.firstOrNull { it.lecture.code == l.code && it.lecture.start == l.start && it.lecture.day == l.day }?.state
    val status: CharSequence = when (state) {
      LState.NOW -> colored(c.onNow(minutesUntil(now, l.end)), CarColor.GREEN)
      LState.NEXT -> colored(c.nextIn(minutesUntil(now, l.start)), CarColor.BLUE)
      else -> c.sectionOf(l.kind, l.section)
    }
    val rows = mutableListOf<Row>()
    rows += paneRow(c, c.x.range(l.start, l.end), status, CarArt.icon(carContext, R.drawable.qw_car_clock, teal))
    rows += paneRow(c, l.room.ifEmpty { "—" }, l.instructor, CarArt.icon(carContext, R.drawable.qw_car_place, teal))
    snap?.car?.absence?.firstOrNull { it.code == l.code }?.let { a ->
      val color = when (a.level) {
        "exceeded", "danger" -> CarColor.RED
        "warning" -> CarColor.YELLOW
        else -> null
      }
      rows += paneRow(c, c.absenceTitle(a), colored(c.absenceLeft(a), color), CarArt.icon(carContext, R.drawable.qw_car_busy, teal))
    }
    val due = snap?.taskList(now)?.all?.filter { it.code == l.code } ?: emptyList()
    val tasksIcon = CarArt.icon(carContext, R.drawable.qw_car_checklist, teal)
    rows += if (due.isEmpty()) {
      paneRow(c, c.noTasksForCourse, null, tasksIcon)
    } else {
      val first = due.first()
      paneRow(c, c.tasksDue(due.size), listOf(first.title, c.x.taskWhen(first, now)).filter { it.isNotEmpty() }.joinToString(" · "), tasksIcon)
    }

    val pane = Pane.Builder()
    rows.take(carContext.paneLimit()).forEach { pane.addRow(it) }
    if (carContext.carAppApiLevel >= 4) {
      val under = if (l.section.isNotEmpty()) "${c.x.section} ${l.section}" else l.kind
      pane.setImage(CarArt.courseImage(l.code, under, l.bg, l.text))
    }
    if (l.room.isNotEmpty()) {
      val go = Action.Builder()
        .setTitle(c.d(c.navigate))
        .setIcon(CarArt.icon(carContext, R.drawable.qw_car_nav))
        .setOnClickListener { navigate(carContext, l.room, c) }
      if (carContext.carAppApiLevel >= 4) go.setFlags(Action.FLAG_PRIMARY).setBackgroundColor(CarArt.color(0xFF0E8FA6L))
      pane.addAction(go.build())
    }
    pane.addAction(
      Action.Builder()
        .setTitle(c.d(c.courseTasks))
        .setIcon(CarArt.icon(carContext, R.drawable.qw_car_checklist))
        .setOnClickListener { screenManager.push(CourseTasksScreen(carContext, l.code, l.name.ifEmpty { l.code })) }
        .build(),
    )
    @Suppress("DEPRECATION")
    return PaneTemplate.Builder(pane.build()).setTitle(c.d(l.name.ifEmpty { l.code })).setHeaderAction(Action.BACK).build()
  }
}

internal fun paneRow(c: CarTxt, title: CharSequence, text: CharSequence?, icon: androidx.car.app.model.CarIcon): Row {
  val r = Row.Builder().setTitle(c.d(title)).setImage(icon, Row.IMAGE_TYPE_SMALL)
  if (!text.isNullOrEmpty()) r.addText(c.d(text))
  return r.build()
}

/**
 * The whole car screen on hosts without tabs (car API level below 6): the Lectures tab's content as
 * one list. The title never changes, so a redraw counts as a refresh of the same screen.
 */
class LecturesScreen(carContext: CarContext) : Screen(carContext), DefaultLifecycleObserver {
  private val handler = Handler(Looper.getMainLooper())
  private val redraw = Runnable { invalidate() }

  // Kept as a field: SharedPreferences only holds its listeners weakly.
  private val onSnapshot = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
    if (WidgetStore.isDataKey(key)) invalidate()
  }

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
    scheduleRedraw(handler, redraw, snap, now)
    return LecturesContent.build(this, snap, now, CarTxt(snap?.ar ?: true), standalone = true)
  }
}

/**
 * Redraws when a lecture starts or ends, a task falls due, or at midnight; with `minutes`, also every
 * minute while a lecture is on or ahead today (the lectures' countdowns).
 */
internal fun scheduleRedraw(handler: Handler, redraw: Runnable, snap: Snapshot?, now: LocalDateTime, minutes: Boolean = true) {
  handler.removeCallbacks(redraw)
  val wait = Duration.between(now, nextRefresh(snap, now, minutes)).toMillis()
  handler.postDelayed(redraw, wait.coerceIn(1_000L, 24 * 60 * 60 * 1_000L))
}
