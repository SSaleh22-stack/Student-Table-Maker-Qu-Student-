package net.qustudent.widgets.car

import android.content.res.Resources
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextUtils
import android.view.View
import net.qustudent.widgets.Txt
import net.qustudent.widgets.dayKey
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * Car screen text in the app's language (Arabic or English), on top of the widgets' (Txt).
 *
 * Android Auto lays the screen out in the phone's language, not the app's: on a phone set to English
 * an Arabic line is laid out left to right, so its parts come out in the wrong order ("CS 101 · مبنى 5",
 * times, counts). Every line the car shows goes through [d], which keeps it in the app's direction.
 */
internal class CarTxt(val ar: Boolean) {
  val x = Txt(ar)
  private fun t(a: String, e: String) = if (ar) a else e

  /**
   * A line kept in the app's direction (right to left in Arabic) whatever the car's direction: wrapped
   * in a Unicode isolate (RLI or LRI … PDI). Spans (colours, icons) are kept.
   */
  fun d(s: CharSequence): CharSequence {
    if (s.isEmpty()) return s
    val open = if (ar) RLI else LRI
    if (s is Spanned) return SpannableStringBuilder().append(open).append(s).append(PDI)
    return "$open$s$PDI"
  }

  /**
   * The car lays out the other way round from the app (an English phone with the app in Arabic, or the
   * reverse): the tabs are then put in the app's reading order, so المحاضرات sits on the right.
   */
  val mirrored: Boolean get() = carRtl() != ar

  // Tabs. Their titles never change while the car screen is open: Android Auto counts a tab bar with a
  // changed title as a new screen, and closes the app after five.
  val lecturesTab get() = t("المحاضرات", "Lectures")
  val tasksTab get() = t("المهام", "Tasks")
  val calendarTab get() = t("التقويم", "Calendar")
  val notebooksTab get() = t("المذكرات", "Notebooks")

  // Lectures
  val title get() = t("محاضراتي", "My lectures")
  val now get() = x.now
  fun nowOf(i: Int, n: Int) = t("الآن · المحاضرة $i من $n", "Now · lecture $i of $n")
  val laterToday get() = t("لاحقًا اليوم", "Later today")
  fun later(n: Int, lastEnd: Int) =
    t("لاحقًا اليوم · ${x.lectures(n)} · آخرها ${Txt.ltr(x.clock(lastEnd))}", "Later today · ${x.lectures(n)} · last ends ${x.clock(lastEnd)}")
  fun onNow(mins: Int) = t("جارية الآن · تنتهي ${x.inDuration(mins)}", "On now · ends ${x.inDuration(mins)}")
  fun nextIn(mins: Int) = t("التالية · تبدأ ${x.inDuration(mins)}", "Next · starts ${x.inDuration(mins)}")
  fun free(mins: Int) = t("فراغ ${x.duration(mins)}", "Free · ${x.duration(mins)}")
  fun sectionOf(kind: String, section: String) =
    listOf(kind, if (section.isNotEmpty()) "${x.section} $section" else "").filter { it.isNotEmpty() }.joinToString(" · ")
  val noneSoon get() = t("لا محاضرات في الأسبوعين القادمين", "No lectures in the next two weeks")
  val cantNavigate get() = t("تعذّر بدء الملاحة", "Couldn't start navigation")
  val openMaps get() = t("إذا لم تبدأ الملاحة فافتح خرائط قوقل", "If navigation doesn't start, open Google Maps")
  val navigate get() = t("ابدأ الملاحة", "Navigate")
  val navigateShort get() = t("ملاحة", "Navigate")

  /** "غدًا" / "الأحد · 7 ديسمبر" */
  fun dayHeader(d: LocalDate, today: LocalDate): String =
    if (d == today.plusDays(1)) x.tomorrow else "${x.dayName(dayKey(d))} · ${x.date(d)}"

  /** "الأحد 7 ديسمبر" */
  fun day(d: LocalDate) = "${x.dayName(dayKey(d))} ${x.date(d)}"

  /** "بعد 9 أيام" / "in 9 days" (from today) */
  fun inDays(n: Long): String = when {
    n <= 0 -> x.today
    n == 1L -> x.tomorrow
    !ar -> "in $n days"
    n == 2L -> "بعد يومين"
    n in 3..10 -> "بعد $n أيام"
    else -> "بعد $n يومًا"
  }

  fun backOn(d: LocalDate, days: Long) = t("تعود الدراسة ${day(d)} · ${inDays(days)}", "Classes resume ${day(d)} · ${inDays(days)}")

  // Exam-period mode
  fun examsUntil(title: String, end: LocalDate) = t("$title · حتى ${day(end)}", "$title · until ${day(end)}")
  fun examPeriod(p: String) = t("فترة الاختبار $p", "Exam period $p")
  val noExamPeriod get() = t("لا فترة اختبار في البوابة", "No exam period on the portal")

  // Lecture details
  fun absenceTitle(a: CarAbsence) =
    t("غياب ${num(a.absent)} من ${num(a.total)} ساعة · ${a.percent}%", "Absent ${num(a.absent)} of ${num(a.total)} hours · ${a.percent}%")
  fun absenceLeft(a: CarAbsence) = when (a.level) {
    "exceeded" -> t("تم تجاوز الحد", "Limit exceeded")
    else -> t("متبقٍ لك ${num(a.left)} ساعة · ${level(a.level)}", "${num(a.left)} hours left · ${level(a.level)}")
  }
  private fun level(l: String) = when (l) {
    "warning" -> t("تحذير", "Warning")
    "danger" -> t("خطر", "Danger")
    "exceeded" -> t("تم تجاوز الحد", "Limit exceeded")
    else -> t("آمن", "Safe")
  }
  fun tasksDue(n: Int): String = if (!ar) (if (n == 1) "1 task due" else "$n tasks due") else when (n) {
    1 -> "مهمة واحدة مستحقة"
    2 -> "مهمتان مستحقتان"
    in 3..10 -> "$n مهام مستحقة"
    else -> "$n مهمة مستحقة"
  }
  val noTasksForCourse get() = t("لا مهام مفتوحة لهذا المقرر", "No open tasks for this course")
  val courseTasks get() = t("مهام المقرر", "Course tasks")

  // Tasks
  val overdue get() = x.overdue
  val today get() = x.today
  val tomorrow get() = x.tomorrow
  val fromBlackboard get() = t("من Blackboard", "from Blackboard")
  val doneUndo get() = t("تمّت · اضغط مرة أخرى للتراجع", "Done · tap again to undo")
  val doneMoved get() = t("تمّت · تنتقل إلى موعدها القادم", "Done · moves to its next date")
  fun doneToast(title: String) = t("تم إنجاز «$title»", "Done: “$title”")
  val reopened get() = t("أُعيدت المهمة", "Task reopened")
  val noTasks get() = t("لا مهام متأخرة أو لليوم وغدًا\nالمهام الأبعد تجدها في التطبيق", "Nothing overdue, today or tomorrow\nLater tasks are in the app")
  val markDone get() = t("تمّت", "Done")
  val notes get() = t("الملاحظات", "Notes")

  // Calendar
  val closing get() = t("يُغلق قريبًا", "Closing soon")
  val comingUp get() = t("القادم", "Coming up")
  val goingOn get() = t("الآن", "Now")
  val lastDay get() = t("اليوم آخر يوم", "Last day today")
  fun closes(end: LocalDate, days: Long) = t("يُغلق ${day(end)} · ${inDays(days)}", "Closes ${day(end)} · ${inDays(days)}")
  fun span(e: CarEvent) = if (e.end != null && e.end != e.start) "${day(e.start)} – ${day(e.end)}" else day(e.start)
  fun startsIn(days: Long) = t("تبدأ ${inDays(days)}", "Starts ${inDays(days)}")
  fun endsOn(end: LocalDate) = t("حتى ${day(end)}", "Until ${day(end)}")
  val noEvents get() = t("لا مواعيد قادمة في التقويم", "Nothing coming up in the calendar")
  /** The snapshot came from an app version that doesn't write the car's calendar and notebooks. */
  val openAppForCalendar get() = t("افتح التطبيق مرة ليظهر التقويم هنا", "Open the app once to see the calendar here")

  // Notebooks
  fun pages(n: Int): String = if (!ar) (if (n == 1) "1 page" else "$n pages") else when (n) {
    1 -> "صفحة واحدة"
    2 -> "صفحتان"
    in 3..10 -> "$n صفحات"
    else -> "$n صفحة"
  }
  fun page(i: Int) = t("صفحة $i", "Page $i")
  fun pageOf(i: Int, n: Int) = t("صفحة $i من $n", "Page $i of $n")
  val lastChanged get() = t("آخر تعديل", "Last changed")
  val viewOnly get() = t("للعرض فقط", "View only")
  val previous get() = t("السابقة", "Previous")
  val next get() = t("التالية", "Next")
  val firstPage get() = t("هذه أول صفحة", "This is the first page")
  val lastPage get() = t("هذه آخر صفحة", "This is the last page")
  val pagesWhenStopped get() = t("الصفحات تُعرض عند التوقف فقط", "Pages show only while stopped")
  val stopToRead get() = t("أوقف السيارة لمتابعة القراءة", "Stop the car to keep reading")
  /** Said on the car while the phone asks for the permission. */
  val allowSpeed get() = t("اسمح من الجوال بقراءة السرعة لإخفاء الصفحة أثناء القيادة", "Allow reading the speed on your phone, to hide pages while driving")
  val noNotebooks get() = t("لا مذكرات بعد", "No notebooks yet")
  val openAppForNotebooks get() = t("افتح التطبيق مرة لتظهر مذكراتك هنا", "Open the app once to see your notebooks here")
  /** The app saves page pictures for the car when it starts and when it goes to the background. */
  val noPageImages get() = t("افتح التطبيق مرة لتظهر صفحات المذكرة هنا", "Open the app once to see this notebook's pages here")
  val somethingWrong get() = t("تعذّر عرض هذه الصفحة", "Couldn't show this page")

  /** "اليوم" / "أمس" / "الأحد" / "7 ديسمبر" for an ISO time. */
  fun whenChanged(iso: String, today: LocalDate): String {
    val d = try {
      Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalDate()
    } catch (_: Exception) {
      return ""
    }
    val ago = ChronoUnit.DAYS.between(d, today)
    return when {
      ago == 0L -> x.today
      ago == 1L -> x.yesterday
      ago in 2..6 -> x.dayName(dayKey(d))
      else -> x.date(d)
    }
  }

  // Before-lecture alert
  fun alertTitle(name: String, mins: Int) = t("$name تبدأ بعد $mins د", "$name starts in $mins min")
  val alertChannel get() = t("قبل المحاضرة", "Before lectures")

  /** 4 → "4", 4.5 → "4.5" */
  private fun num(v: Double): String = if (v == Math.floor(v)) v.toLong().toString() else "%.1f".format(java.util.Locale.ROOT, v)
}

private const val RLI = '\u2067'
private const val LRI = '\u2066'
private const val PDI = '\u2069'

/**
 * Whether Android Auto draws right to left. It follows the phone's language (the system's, not a
 * per-app language the student may have picked for QU Student).
 */
internal fun carRtl(): Boolean =
  TextUtils.getLayoutDirectionFromLocale(Resources.getSystem().configuration.locales[0]) == View.LAYOUT_DIRECTION_RTL
