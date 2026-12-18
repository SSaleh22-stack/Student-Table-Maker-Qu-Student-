package net.qustudent.widgets.car

import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.util.Log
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
 * The Android Auto screen on hosts with tabs (car API level 6 and later): المحاضرات, المهام, التقويم
 * and, when app.json turns it on, المذكرات. It reads the widget snapshot, so it works without opening
 * the app, and redraws when the app saves a new one or a lecture starts or ends.
 *
 * The tab titles and icons never change while it is open: Android Auto treats a tab bar whose tabs
 * changed as a new screen, and closes the app after five (the task count used to be in a title).
 * When the car lays out the other way from the app's language, the tabs are listed in reverse, so
 * they still read in the app's order (المحاضرات on the right for Arabic on an English phone).
 */
class HomeScreen(carContext: CarContext) : Screen(carContext), DefaultLifecycleObserver {
  private val handler = Handler(Looper.getMainLooper())
  private val redraw = Runnable { invalidate() }
  private val ticks = TaskTicks(carContext) { invalidate() }
  private val notebooks = carContext.notebooksOn()
  private var active = LECTURES

  // Kept as a field: SharedPreferences only holds its listeners weakly.
  private val onSnapshot = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
    if (WidgetStore.isDataKey(key)) invalidate()
  }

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
    if (active == NOTEBOOKS && !notebooks) active = LECTURES
    // Every minute only on the lectures tab (its countdowns); the others at lecture marks and midnight.
    scheduleRedraw(handler, redraw, snap, now, minutes = active == LECTURES)

    // A tab that can't be drawn shows a message instead of taking the whole car screen down.
    val contents = try {
      val content = when (active) {
        TASKS -> TasksContent.build(this, snap, now, c, ticks)
        CALENDAR -> CalendarContent.build(this, snap, now, c)
        NOTEBOOKS -> NotebooksContent.build(this, snap, now, c)
        else -> LecturesContent.build(this, snap, now, c, standalone = false)
      }
      TabContents.Builder(content).build()
    } catch (e: Exception) {
      Log.w(TAG, "tab $active", e)
      TabContents.Builder(messageTemplate(carContext, c, c.somethingWrong, R.drawable.qw_car_school)).build()
    }

    val b = TabTemplate.Builder(object : TabTemplate.TabCallback {
      override fun onTabSelected(tabContentId: String) {
        active = tabContentId
        invalidate()
      }
    }).setHeaderAction(Action.APP_ICON)
    // The titles are fixed for the whole visit; the tasks tab has no count (see above).
    val tabs = mutableListOf(
      tab(c, c.lecturesTab, R.drawable.qw_car_school, LECTURES),
      tab(c, c.tasksTab, R.drawable.qw_car_checklist, TASKS),
      tab(c, c.calendarTab, R.drawable.qw_car_calendar, CALENDAR),
    )
    if (notebooks) tabs += tab(c, c.notebooksTab, R.drawable.qw_car_book, NOTEBOOKS)
    if (c.mirrored) tabs.reverse()
    tabs.forEach { b.addTab(it) }
    return b.setTabContents(contents).setActiveTabContentId(active).build()
  }

  private fun tab(c: CarTxt, title: String, icon: Int, id: String): Tab =
    Tab.Builder().setTitle(c.d(title)).setIcon(CarArt.icon(carContext, icon)).setContentId(id).build()

  private companion object {
    const val TAG = "QuCar"
    const val LECTURES = "lectures"
    const val TASKS = "tasks"
    const val CALENDAR = "calendar"
    const val NOTEBOOKS = "notebooks"
  }
}
