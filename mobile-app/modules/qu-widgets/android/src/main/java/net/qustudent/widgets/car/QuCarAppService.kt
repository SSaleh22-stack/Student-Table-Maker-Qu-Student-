package net.qustudent.widgets.car

import android.content.Intent
import android.content.pm.ApplicationInfo
import androidx.car.app.CarAppService
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator
import net.qustudent.widgets.WidgetStore

/**
 * Android Auto (Car App Library, category POI; also NAVIGATION in builds with full-screen notebook
 * pages, plugins/withCarApps.ts): today's lectures with their buildings (a tap starts
 * navigation there), the tasks, the academic calendar and, when turned on, the notebooks. It reads
 * the same snapshot as the home-screen widgets (WidgetData.kt), so it works without opening the app.
 *
 * Hosts with tabs (car API level 6+) get HomeScreen; older ones the lectures as one list.
 *
 * The manifest entry is added only when app.json turns Android Auto on (plugins/withCarApps.ts): Google
 * holds every update of the app until its Android Auto review passes, so it can be left out of a release.
 */
class QuCarAppService : CarAppService() {
  override fun createHostValidator(): HostValidator {
    val debuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    // Debug builds also run in the Desktop Head Unit; release builds only talk to Google's hosts.
    return if (debuggable) {
      HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    } else {
      HostValidator.Builder(applicationContext)
        .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample)
        .build()
    }
  }

  override fun onCreateSession(): Session = object : Session() {
    override fun onCreateScreen(intent: Intent): Screen {
      val screen = if (carContext.carAppApiLevel >= 6) HomeScreen(carContext) else LecturesScreen(carContext)
      handle(intent)
      return screen
    }

    override fun onNewIntent(intent: Intent) {
      handle(intent)
    }

    private fun handle(intent: Intent) {
      val c = CarTxt(WidgetStore.load(carContext)?.ar ?: true)
      when (intent.action) {
        // The Navigate button of the before-lecture alert (LectureAlerts.kt).
        LectureAlerts.ACTION_NAVIGATE -> navigate(carContext, intent.getStringExtra(LectureAlerts.EXTRA_ROOM) ?: return, c)
        // Only in builds with full-screen notebook pages, which count as a navigation app.
        CarContext.ACTION_NAVIGATE -> passToMaps(carContext, intent.data, c)
      }
    }
  }
}
