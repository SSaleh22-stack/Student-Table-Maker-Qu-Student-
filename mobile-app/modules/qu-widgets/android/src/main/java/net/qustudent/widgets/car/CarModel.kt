package net.qustudent.widgets.car

import org.json.JSONObject
import java.time.LocalDate

/**
 * What only the car screens read from the widget snapshot (`car`, written by src/lib/carData.ts):
 * each course's absences, the academic calendar's coming events, the notebooks, and the
 * before-lecture alert setting. Every field is optional, so an older snapshot still loads.
 */
data class CarData(
  /** The before-lecture alert is on (More › Settings in the app) */
  val alert: Boolean,
  val alertMinutes: Int,
  val absence: List<CarAbsence>,
  val events: List<CarEvent>,
  val notebooks: List<CarNotebook>,
) {
  companion object {
    fun parse(o: JSONObject): CarData {
      val absence = mutableListOf<CarAbsence>()
      o.optJSONArray("absence")?.let { a ->
        for (i in 0 until a.length()) {
          val x = a.optJSONObject(i) ?: continue
          absence += CarAbsence(
            code = x.optString("code"),
            absent = x.optDouble("absent", 0.0),
            total = x.optDouble("total", 0.0),
            percent = x.optInt("percent"),
            left = x.optDouble("left", 0.0),
            level = x.optString("level", "safe"),
          )
        }
      }
      val events = mutableListOf<CarEvent>()
      o.optJSONArray("events")?.let { a ->
        for (i in 0 until a.length()) {
          val x = a.optJSONObject(i) ?: continue
          val start = dateOrNull(x.optString("start")) ?: continue
          events += CarEvent(
            title = x.optString("title"),
            start = start,
            end = if (x.has("end")) dateOrNull(x.optString("end")) else null,
            kind = x.optString("kind", "study"),
          )
        }
      }
      val notebooks = mutableListOf<CarNotebook>()
      o.optJSONArray("notebooks")?.let { a ->
        for (i in 0 until a.length()) {
          val x = a.optJSONObject(i) ?: continue
          val id = x.optString("id")
          if (id.isEmpty()) continue
          notebooks += CarNotebook(
            id = id,
            title = x.optString("title"),
            code = if (x.has("code")) x.optString("code").ifEmpty { null } else null,
            pages = x.optInt("pages"),
            updated = x.optString("updated"),
          )
        }
      }
      return CarData(
        alert = o.optBoolean("alert"),
        alertMinutes = o.optInt("alertMinutes", 15).coerceIn(1, 120),
        absence = absence,
        events = events.sortedBy { it.start },
        notebooks = notebooks,
      )
    }

    private fun dateOrNull(s: String): LocalDate? = try {
      LocalDate.parse(s)
    } catch (_: Exception) {
      null
    }
  }
}

/** A course's absences, as the app's absence calculator shows them. */
data class CarAbsence(
  /** The course code as the lectures carry it ("CS 101") */
  val code: String,
  val absent: Double,
  val total: Double,
  val percent: Int,
  val left: Double,
  /** safe, warning, danger or exceeded */
  val level: String,
)

/** An academic calendar event. kind: study, deadline, holiday, exam or reg (src/lib/calendar/eventKind.ts). */
data class CarEvent(
  val title: String,
  val start: LocalDate,
  val end: LocalDate?,
  val kind: String,
) {
  /** Going on today (a one-day event only on its day). */
  fun isOn(today: LocalDate): Boolean = !start.isAfter(today) && !(end ?: start).isBefore(today)

  /** An open window closing soon, as the app's calendar lists them ("مواعيد تُغلق"). */
  fun isClosing(today: LocalDate): Boolean = end != null && kind != "holiday" && isOn(today)
}

/** A notebook (المذكرات). Its cover is notebooks/<id>/thumbs/cover.png in the app's files. */
data class CarNotebook(
  val id: String,
  val title: String,
  val code: String?,
  val pages: Int,
  /** ISO time of the last change */
  val updated: String,
)
