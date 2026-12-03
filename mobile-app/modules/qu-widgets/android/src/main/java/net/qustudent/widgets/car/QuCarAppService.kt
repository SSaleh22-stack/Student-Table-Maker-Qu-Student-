package net.qustudent.widgets.car

import android.content.Intent
import android.content.pm.ApplicationInfo
import androidx.car.app.CarAppService
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator

/**
 * Android Auto (Car App Library, category POI): today's lectures, each with its building, and a tap
 * starts navigation there. It reads the same snapshot as the home-screen widgets (WidgetData.kt), so
 * it works without opening the app.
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
    override fun onCreateScreen(intent: Intent): Screen = LecturesScreen(carContext)
  }
}
