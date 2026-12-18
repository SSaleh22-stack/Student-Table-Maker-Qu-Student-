package net.qustudent.widgets.car

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.CarColor
import androidx.car.app.model.Pane
import androidx.car.app.model.PaneTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import net.qustudent.widgets.R
import net.qustudent.widgets.Snapshot
import net.qustudent.widgets.WidgetStore
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/**
 * The Calendar tab (the university's academic calendar, as on the app's calendar screen): windows
 * closing soon (withdrawal, transfers…), what is going on now, and what is coming up. A tap opens
 * the event; the final exams list each course's exam period.
 */
internal object CalendarContent {
  fun build(screen: Screen, snap: Snapshot?, now: LocalDateTime, c: CarTxt): Template {
    val cx = screen.carContext
    val today = now.toLocalDate()
    // No `car` part: the snapshot was written by an app version that doesn't send the car its calendar
    // (an over-the-air update made before the car screens, for one), not an empty calendar.
    val car = snap?.car ?: return messageTemplate(cx, c, c.openAppForCalendar, R.drawable.qw_car_calendar)
    val events = car.events
    val closing = events.filter { it.isClosing(today) }.sortedBy { it.end }
    val goingOn = events.filter { it.isOn(today) && !it.isClosing(today) }
    val coming = events.filter { it.start.isAfter(today) }
    val sections = listOf(
      Section(c.closing, closing.map { row(screen, it, today, c) }.toMutableList()),
      Section(c.goingOn, goingOn.map { row(screen, it, today, c) }.toMutableList()),
      Section(c.comingUp, coming.map { row(screen, it, today, c) }.toMutableList()),
    )
    if (sections.all { it.rows.isEmpty() }) return messageTemplate(cx, c, c.noEvents, R.drawable.qw_car_calendar)
    return listTemplate(fit(sections, cx.listLimit()), c)
  }

  private fun row(screen: Screen, e: CarEvent, today: LocalDate, c: CarTxt): Row {
    val cx = screen.carContext
    val closing = e.isClosing(today)
    val (icon, color) = eventLook(e.kind, closing)
    return Row.Builder()
      .setTitle(c.d(e.title.ifEmpty { "—" }))
      .addText(c.d(line(e, today, c)))
      .setImage(CarArt.kindTile(cx, icon, color), Row.IMAGE_TYPE_LARGE)
      .setOnClickListener { screen.screenManager.push(EventDetailsScreen(cx, e)) }
      .build()
  }

  /** "اليوم آخر يوم", "يُغلق السبت 9 يناير · بعد 6 أيام", "الأحد 27 ديسمبر – الخميس 7 يناير · بعد 14 يومًا" */
  fun line(e: CarEvent, today: LocalDate, c: CarTxt): CharSequence {
    val end = e.end
    return when {
      e.isClosing(today) && end == today -> colored(c.lastDay, CarColor.RED)
      e.isClosing(today) && end != null -> c.closes(end, ChronoUnit.DAYS.between(today, end))
      e.start.isAfter(today) -> "${c.span(e)} · ${c.inDays(ChronoUnit.DAYS.between(today, e.start))}"
      end != null -> c.endsOn(end)
      else -> c.today
    }
  }
}

/** An academic calendar event; for the final exams, each course's exam period from the portal. */
internal class EventDetailsScreen(carContext: CarContext, private val e: CarEvent) : Screen(carContext) {
  override fun onGetTemplate(): Template {
    val snap = WidgetStore.load(carContext)
    val c = CarTxt(snap?.ar ?: true)
    val today = LocalDate.now()
    val teal = CarArt.color(TEAL)
    val rows = mutableListOf<Row>()
    rows += paneRow(c, c.span(e), CalendarContent.line(e, today, c), CarArt.icon(carContext, R.drawable.qw_car_calendar, teal))
    if (e.kind == "exam" && snap != null) {
      val courses = snap.lectures.groupBy { it.code }.values
        .map { group -> group.firstOrNull { it.exam != null } ?: group.first() }
        .sortedWith(compareBy({ it.exam?.toIntOrNull() ?: Int.MAX_VALUE }, { it.name }))
      for (l in courses) {
        rows += paneRow(c, l.name.ifEmpty { l.code }, l.exam?.let { c.examPeriod(it) } ?: c.noExamPeriod, CarArt.courseTile(l.code, l.bg, l.text))
      }
    }
    val pane = Pane.Builder()
    rows.take(carContext.paneLimit()).forEach { pane.addRow(it) }
    if (carContext.carAppApiLevel >= 4) {
      val (icon, color) = eventLook(e.kind, e.isClosing(today))
      pane.setImage(CarArt.kindTile(carContext, icon, color, size = CarArt.PANE_IMAGE))
    }
    @Suppress("DEPRECATION")
    return PaneTemplate.Builder(pane.build()).setTitle(c.d(e.title.ifEmpty { "—" })).setHeaderAction(Action.BACK).build()
  }
}
