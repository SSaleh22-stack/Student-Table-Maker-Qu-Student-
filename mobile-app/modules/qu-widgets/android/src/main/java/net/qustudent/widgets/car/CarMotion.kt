package net.qustudent.widgets.car

import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.hardware.CarHardwareManager
import androidx.car.app.hardware.common.CarValue
import androidx.car.app.hardware.common.OnCarDataAvailableListener
import androidx.car.app.hardware.info.Speed
import androidx.core.content.ContextCompat
import kotlin.math.abs

/**
 * Tells when the car moves, from its speed, so a page that fills the screen hides while driving
 * (PageSurface). Asked for only by builds with full-screen pages (plugins/withCarApps.ts).
 *
 * The student allows it once, on the phone. Without it, or in a car that doesn't share its speed, the
 * car counts as standing still: the page stays, and only the page buttons are limited to a parked car.
 */
internal class CarMotion(private val cx: CarContext, private val onChange: (Boolean) -> Unit) {
  private var listening = false
  private var moving = false

  private val listener = OnCarDataAvailableListener<Speed> { s ->
    val v = listOf(s.rawSpeedMetersPerSecond, s.displaySpeedMetersPerSecond)
      .firstOrNull { it.status == CarValue.STATUS_SUCCESS && it.value != null }?.value
    if (v != null) {
      val now = moves(moving, v)
      if (now != moving) {
        moving = now
        onChange(now)
      }
    }
  }

  fun start() {
    if (listening || !allowed()) return
    try {
      cx.getCarService(CarHardwareManager::class.java).carInfo.addSpeedListener(ContextCompat.getMainExecutor(cx), listener)
      listening = true
    } catch (e: Exception) {
      Log.w(TAG, "no speed from this car", e)
    }
  }

  fun stop() {
    if (!listening) return
    listening = false
    try {
      cx.getCarService(CarHardwareManager::class.java).carInfo.removeSpeedListener(listener)
    } catch (_: Exception) {
    }
  }

  /** Asks on the phone, until the student has answered once. */
  fun askOnce(c: CarTxt) {
    if (allowed() || cx.carAppApiLevel < 3 || !declared()) return
    val prefs = cx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.getBoolean(ANSWERED, false)) return
    try {
      cx.requestPermissions(listOf(PERMISSION)) { granted, _ ->
        prefs.edit().putBoolean(ANSWERED, true).apply()
        if (PERMISSION in granted) start()
      }
      CarToast.makeText(cx, c.d(c.allowSpeed), CarToast.LENGTH_LONG).show()
    } catch (e: Exception) {
      Log.w(TAG, "speed permission", e)
    }
  }

  private fun allowed() = cx.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED

  private fun declared(): Boolean = PERMISSION in cx.askedPermissions()

  companion object {
    private const val TAG = "QuCar"
    private const val PREFS = "qu_widgets"
    private const val ANSWERED = "carSpeedAnswered"
    const val PERMISSION = "com.google.android.gms.permission.CAR_SPEED"

    /** Moving from about 5 km/h, standing again below 2 (metres per second), so a slow roll doesn't flicker. */
    fun moves(before: Boolean, speed: Float): Boolean = abs(speed) > (if (before) 0.5f else 1.4f)
  }
}
