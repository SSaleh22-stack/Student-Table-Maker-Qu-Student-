package net.qustudent.widgets.car

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.CarColor
import androidx.car.app.model.LongMessageTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import net.qustudent.widgets.R
import net.qustudent.widgets.Snapshot
import net.qustudent.widgets.TaskGroup
import net.qustudent.widgets.WTask
import net.qustudent.widgets.WidgetStore
import net.qustudent.widgets.isOverdue
import net.qustudent.widgets.taskList
import java.time.LocalDateTime

/**
 * The Tasks tab: overdue, today's and tomorrow's open tasks (later ones stay in the app). A tap ticks
 * a task off; it stays as "done" with a second tap to undo. Tasks with notes get a button that opens
 * them (shown only while parked). Homework and quizzes get an icon before their line.
 */
internal object TasksContent {
  private enum class Group { OVERDUE, TODAY, TOMORROW }

  /** The open tasks the tab lists, in their groups. */
  private fun groups(snap: Snapshot, now: LocalDateTime): Map<Group, List<WTask>> {
    val tomorrow = now.toLocalDate().plusDays(1).toString()
    val list = snap.taskList(now)
    return mapOf(
      Group.OVERDUE to (list.sections.firstOrNull { it.group == TaskGroup.OVERDUE }?.tasks ?: emptyList()),
      Group.TODAY to (list.sections.firstOrNull { it.group == TaskGroup.TODAY }?.tasks ?: emptyList()),
      Group.TOMORROW to (list.sections.firstOrNull { it.group == TaskGroup.UPCOMING }?.tasks?.filter { it.date == tomorrow } ?: emptyList()),
    )
  }

  /** How many open tasks the tab lists: its title shows the count (idea 8). */
  fun count(snap: Snapshot?, now: LocalDateTime): Int = if (snap == null) 0 else groups(snap, now).values.sumOf { it.size }

  fun build(screen: Screen, snap: Snapshot?, now: LocalDateTime, c: CarTxt, ticks: TaskTicks): Template {
    val cx = screen.carContext
    val open = if (snap == null) emptyMap() else groups(snap, now)
    val tomorrow = now.toLocalDate().plusDays(1).toString()
    // Tasks ticked in this car session go back to their group, shown as done.
    fun groupOf(t: WTask): Group? = when {
      t.isOverdue(now) -> Group.OVERDUE
      t.date == now.toLocalDate().toString() -> Group.TODAY
      t.date == tomorrow -> Group.TOMORROW
      else -> null
    }
    val sections = listOf(
      Section(c.overdue) to Group.OVERDUE,
      Section(c.today) to Group.TODAY,
      Section(c.tomorrow) to Group.TOMORROW,
    ).map { (s, g) ->
      val rows = (open[g] ?: emptyList()).filter { !ticks.ticked.containsKey(it.id) }.map { it to false } +
        ticks.ticked.values.filter { groupOf(it) == g }.map { it to true }
      // A ticked task keeps its place in its group (by date and time, then title).
      rows.sortedWith(compareBy({ it.first.date ?: "9999-99-99" }, { it.first.time ?: "99:99" }, { it.first.title }))
        .forEach { (t, done) -> s.rows += taskRow(screen, t, now, c, ticks, done) }
      s
    }
    if (sections.all { it.rows.isEmpty() }) return messageTemplate(cx, c.noTasks, R.drawable.qw_car_check)
    return listTemplate(fit(sections, cx.listLimit()))
  }

  fun taskRow(screen: Screen, t: WTask, now: LocalDateTime, c: CarTxt, ticks: TaskTicks, done: Boolean): Row {
    val cx = screen.carContext
    val overdue = !done && t.isOverdue(now)
    val r = Row.Builder().setTitle(t.title)
    val line: CharSequence = if (done) {
      colored(if (t.repeat != "none") c.doneMoved else c.doneUndo, CarColor.GREEN)
    } else {
      val parts = listOf(
        if (overdue) c.overdue else "",
        c.x.taskWhen(t, now, labelOverdue = false),
        t.code ?: "",
        if (t.bb) c.fromBlackboard else "",
      ).filter { it.isNotEmpty() }.joinToString(" · ")
      colored(parts, if (overdue) CarColor.RED else null)
    }
    val kind = if (done) null else when (t.kind) {
      "quiz" -> CarArt.icon(cx, R.drawable.qw_car_timer, CarArt.color(0xFFF5B544L))
      "homework" -> CarArt.icon(cx, R.drawable.qw_car_assignment, CarArt.color(0xFFBDC1C6L))
      else -> null
    }
    if (line.isNotEmpty()) r.addText(withIcon(cx, kind, line))
    val mark = when {
      done -> CarArt.icon(cx, R.drawable.qw_car_check, CarArt.color(TEAL))
      overdue -> CarArt.icon(cx, R.drawable.qw_car_ring, CarArt.color(0xFFFF6B6BL))
      else -> CarArt.icon(cx, R.drawable.qw_car_ring, CarArt.color(t.bar ?: 0xFF8A9099L))
    }
    r.setImage(mark, Row.IMAGE_TYPE_SMALL)
    r.setOnClickListener { ticks.toggle(t, c) }
    if (!done && !t.notes.isNullOrBlank() && cx.carAppApiLevel >= 6) {
      r.addAction(
        Action.Builder()
          .setIcon(CarArt.icon(cx, R.drawable.qw_car_notes, CarArt.color(TEAL)))
          .setOnClickListener { screen.screenManager.push(TaskNotesScreen(cx, t, ticks)) }
          .build(),
      )
    }
    return r.build()
  }
}

/**
 * A task's notes (idea 10). LongMessageTemplate shows its text only while the car is parked; while
 * driving the car shows its own message instead. "Done" ticks the task off and goes back.
 */
internal class TaskNotesScreen(carContext: CarContext, private val t: WTask, private val ticks: TaskTicks) : Screen(carContext) {
  override fun onGetTemplate(): Template {
    val c = CarTxt(WidgetStore.load(carContext)?.ar ?: true)
    val b = LongMessageTemplate.Builder(t.notes ?: "")
      .setTitle(t.title)
      .setHeaderAction(Action.BACK)
    if (!ticks.ticked.containsKey(t.id)) {
      val done = Action.Builder()
        .setTitle(c.markDone)
        .setIcon(CarArt.icon(carContext, R.drawable.qw_car_check))
        .setOnClickListener {
          ticks.toggle(t, c)
          screenManager.pop()
        }
      if (carContext.carAppApiLevel >= 4) done.setFlags(Action.FLAG_PRIMARY)
      b.addAction(done.build())
    }
    return b.build()
  }
}

/** A course's open tasks, from the lecture details ("مهام المقرر"). */
internal class CourseTasksScreen(carContext: CarContext, private val code: String, private val name: String) : Screen(carContext) {
  private val ticks = TaskTicks(carContext) { invalidate() }

  override fun onGetTemplate(): Template {
    val snap = WidgetStore.load(carContext)
    val c = CarTxt(snap?.ar ?: true)
    val now = LocalDateTime.now()
    val open = snap?.taskList(now)?.all?.filter { it.code == code && !ticks.ticked.containsKey(it.id) } ?: emptyList()
    val s = Section(name)
    open.forEach { s.rows += TasksContent.taskRow(this, it, now, c, ticks, done = false) }
    ticks.ticked.values.forEach { s.rows += TasksContent.taskRow(this, it, now, c, ticks, done = true) }
    if (s.rows.isEmpty()) {
      return messageTemplate(carContext, c.noTasksForCourse, R.drawable.qw_car_check, standalone = c.courseTasks, back = true)
    }
    return listTemplate(fit(listOf(s), carContext.listLimit()), standalone = c.courseTasks, back = true)
  }
}
