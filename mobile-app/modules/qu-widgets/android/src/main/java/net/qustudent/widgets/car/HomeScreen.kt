package net.qustudent.widgets.car

import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.Tab
import androidx.car.app.model.TabContents
import androidx.car.app.model.TabTemplate
import androidx.car.app.model.Template
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import net.qustudent.widgets.R
import net.qustudent.widgets.WidgetStore
import java.time.LocalDateTime

/**
 * The Android Auto screen on hosts with tabs (car API level 6 and later): المحاضرات, المهام (with its
 * count), التقويم and, when app.json turns it on, المذكرات. It reads the widget snapshot, so it works
 * without opening the app, and redraws when the app saves a new one or a lecture starts or ends.
 */
class HomeScreen(carContext: CarContext) : Screen(carContext), DefaultLifecycleObserver {
  private val handler = Handler(Looper.getMainLooper())
  private val redraw = Runnable { invalidate() }
  private val ticks = TaskTicks(carContext) { invalidate() }
  private val notebooks = carContext.notebooksOn()
  private var active = LECTURES

  // Kept as a field: SharedPreferences only holds its listeners weakly.
  private val onSnapshot = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> invalidate() }

  init {
    lifecycle.addObserver(this)
    // From now on the app saves notebook page pictures for the notebooks tab.
    if (notebooks) CarNotebooksFlag.markSeen(carContext)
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
    scheduleRedraw(handler, redraw, snap, now)
    if (active == NOTEBOOKS && !notebooks) active = LECTURES

    val content = when (active) {
      TASKS -> TasksContent.build(this, snap, now, c, ticks)
      CALENDAR -> CalendarContent.build(this, snap, now, c)
      NOTEBOOKS -> NotebooksContent.build(this, snap, now, c)
      else -> LecturesContent.build(this, snap, now, c, standalone = false)
    }

    val b = TabTemplate.Builder(object : TabTemplate.TabCallback {
      override fun onTabSelected(tabContentId: String) {
        active = tabContentId
        invalidate()
      }
    })
      .setHeaderAction(Action.APP_ICON)
      .addTab(tab(c.lecturesTab, R.drawable.qw_car_school, LECTURES))
      .addTab(tab(c.tasksTab(TasksContent.count(snap, now)), R.drawable.qw_car_checklist, TASKS))
      .addTab(tab(c.calendarTab, R.drawable.qw_car_calendar, CALENDAR))
    if (notebooks) b.addTab(tab(c.notebooksTab, R.drawable.qw_car_book, NOTEBOOKS))
    return b.setTabContents(TabContents.Builder(content).build()).setActiveTabContentId(active).build()
  }

  private fun tab(title: String, icon: Int, id: String): Tab =
    Tab.Builder().setTitle(title).setIcon(CarArt.icon(carContext, icon)).setContentId(id).build()

  private companion object {
    const val LECTURES = "lectures"
    const val TASKS = "tasks"
    const val CALENDAR = "calendar"
    const val NOTEBOOKS = "notebooks"
  }
}
