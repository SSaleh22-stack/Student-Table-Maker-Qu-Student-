package net.qustudent.widgets.car

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.car.app.notification.CarAppExtender
import androidx.car.app.notification.CarPendingIntent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import net.qustudent.widgets.Lecture
import net.qustudent.widgets.R
import net.qustudent.widgets.Snapshot
import net.qustudent.widgets.WidgetStore
import net.qustudent.widgets.lecturesOn
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * The before-lecture alert on Android (idea 1): "التفاضل والتكامل 2 تبدأ بعد 15 د", with the time and
 * room and a Navigate button, on the phone and in Android Auto (CarAppExtender).
 *
 * The app turns it on in More › Settings and writes that into the widget snapshot (car.alert). One
 * alarm waits for the next lecture's alert; when it goes off, the alert is shown and the next one
 * scheduled. It is set again whenever the app saves a snapshot (QuWidgetsModule) and after a restart
 * or a clock change (TickReceiver). Holidays are skipped the same way the widgets skip them.
 *
 * On iOS the app schedules the same alert itself (src/lib/lectureAlerts.ts).
 */
object LectureAlerts {
  /** The Navigate button in the car: opens QuCarAppService, which starts navigation. */
  const val ACTION_NAVIGATE = "net.qustudent.widgets.car.NAVIGATE"
  const val EXTRA_ROOM = "room"
  internal const val ACTION_ALERT = "net.qustudent.widgets.LECTURE_ALERT"
  private const val CHANNEL = "qw_lecture_alerts"
  private const val NOTIFICATION_ID = 7400
  /** An alert that arrives this much late (the phone was asleep) is still shown, with the minutes left. */
  private const val LATE_MINUTES = 10

  fun reschedule(context: Context) {
    val c = context.applicationContext
    val am = c.getSystemService(AlarmManager::class.java) ?: return
    val pi = alarmIntent(c)
    am.cancel(pi)
    val snap = WidgetStore.load(c) ?: return
    val car = snap.car ?: return
    if (!car.alert) return
    val (at, _) = next(snap, LocalDateTime.now(), car.alertMinutes) ?: return
    val ms = at.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    try {
      // Exact when the phone allows it; otherwise Android may deliver it a few minutes late.
      if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, pi)
      } else {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, pi)
      }
    } catch (_: SecurityException) {
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, pi)
    }
  }

  /** The next alert after `now` (within two weeks, skipping no-class days) and its lecture. */
  internal fun next(s: Snapshot, now: LocalDateTime, lead: Int): Pair<LocalDateTime, Lecture>? {
    for (i in 0..14) {
      val d = now.toLocalDate().plusDays(i.toLong())
      for (l in s.lecturesOn(d)) {
        val at = d.atStartOfDay().plusMinutes((l.start - lead).toLong())
        if (at.isAfter(now)) return at to l
      }
    }
    return null
  }

  private fun alarmIntent(c: Context): PendingIntent =
    PendingIntent.getBroadcast(
      c,
      7301,
      Intent(c, LectureAlertReceiver::class.java).setAction(ACTION_ALERT),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  /** The alarm went off: shows the alert for the lecture about to start, then schedules the next. */
  internal fun fire(context: Context) {
    val c = context.applicationContext
    try {
      val snap = WidgetStore.load(c) ?: return
      val car = snap.car ?: return
      if (!car.alert) return
      val now = LocalDateTime.now()
      val m = now.hour * 60 + now.minute
      val l = snap.lecturesOn(now.toLocalDate()).firstOrNull { it.start > m && it.start - m <= car.alertMinutes + LATE_MINUTES } ?: return
      post(c, snap, l, l.start - m)
    } catch (_: Throwable) {
      // An alert that cannot be shown must never crash the app.
    } finally {
      reschedule(c)
    }
  }

  private fun post(c: Context, snap: Snapshot, l: Lecture, mins: Int) {
    val nm = NotificationManagerCompat.from(c)
    if (!nm.areNotificationsEnabled()) return
    val x = CarTxt(snap.ar)
    nm.createNotificationChannel(
      NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH).setName(x.alertChannel).build(),
    )
    val title = x.alertTitle(l.name.ifEmpty { l.code }, mins)
    val text = listOf(x.x.range(l.start, l.end), l.room).filter { it.isNotEmpty() }.joinToString(" · ")
    val small = c.resources.getIdentifier("notification_icon", "drawable", c.packageName).takeIf { it != 0 } ?: R.drawable.qw_car_school
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    val b = NotificationCompat.Builder(c, CHANNEL)
      .setSmallIcon(small)
      .setColor(0xFF0E7490.toInt())
      .setContentTitle(title)
      .setContentText(text)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      // Gone once the lecture has started.
      .setTimeoutAfter(mins * 60_000L)
    c.packageManager.getLaunchIntentForPackage(c.packageName)?.let {
      b.setContentIntent(PendingIntent.getActivity(c, 7310, it, flags))
    }

    // The car lays the alert out in the phone's language: keep its lines in the app's direction.
    val car = CarAppExtender.Builder()
      .setContentTitle(x.d(title))
      .setContentText(x.d(text))
      .setSmallIcon(small)
      .setImportance(NotificationManager.IMPORTANCE_HIGH)
    if (l.room.isNotEmpty()) {
      // On the phone: Maps searches for the building.
      val maps = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(placeQuery(l.room))))
      b.addAction(R.drawable.qw_car_nav, x.navigateShort, PendingIntent.getActivity(c, 7311, maps, flags))
      // In the car: the car app starts navigation (QuCarAppService handles the intent).
      val nav = Intent(ACTION_NAVIGATE)
        .setComponent(ComponentName(c, QuCarAppService::class.java))
        .putExtra(EXTRA_ROOM, l.room)
      car.addAction(R.drawable.qw_car_nav, x.d(x.navigateShort), CarPendingIntent.getCarApp(c, 7312, nav, PendingIntent.FLAG_UPDATE_CURRENT))
    }
    b.extend(car.build())
    try {
      nm.notify(NOTIFICATION_ID, b.build())
    } catch (_: SecurityException) {
      // Notifications were turned off in the meantime.
    }
  }
}

/** The alarm of the before-lecture alert (LectureAlerts). */
class LectureAlertReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == LectureAlerts.ACTION_ALERT) LectureAlerts.fire(context)
  }
}
