import CarPlay
import Foundation
import UIKit
import UserNotifications
import WidgetKit

/// CarPlay: three tabs, as on Android Auto (android/.../car/):
/// - المحاضرات: today's lectures (the one on now, then the rest of the day with free time between
///   them), or the next study day's once today's are over; during the final exams each course with its
///   exam period, and on a holiday its name and when classes resume. A lecture opens its details
///   (time, room, instructor, absences, tasks due) with a Navigate button that opens Maps.
/// - المهام: overdue, today's and tomorrow's tasks. A tap ticks one off (the app applies it the
///   next time it opens, as a tick on the widget); a second tap undoes it.
/// - التقويم: the academic calendar's windows closing soon, what is going on, what is coming up.
///
/// Used only when app.json turns CarPlay on (plugins/withCarApps.ts adds this scene and the entitlement
/// Apple granted). It reads the widget snapshot from the App Group, so it works without opening the app.
///
/// CarPlay lays the screen out in the iPhone's language, not the app's. Every line goes through
/// CarText.d, which keeps it in the app's direction, and when the two differ the tabs are listed in
/// reverse so they read in the app's order (المحاضرات on the right for Arabic on an English iPhone).
/// The tab titles never change while connected (the task count was dropped from its tab).
/// The rules follow targets/widgets/Store.swift and android/.../WidgetData.kt: keep them in step.
@objc(QUCarPlaySceneDelegate)
public final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private weak var scene: CPTemplateApplicationScene?
  private var controller: CPInterfaceController?
  private var tabBar: CPTabBarTemplate?
  private let lectures = CPListTemplate(title: "", sections: [])
  private let tasks = CPListTemplate(title: "", sections: [])
  private let calendar = CPListTemplate(title: "", sections: [])
  private var timer: Timer?
  /// What each tab shows now, to skip redraws that change nothing.
  private var shown = ["", "", ""]
  /// Tasks ticked in this CarPlay session, as they were before the tick: shown as done until it ends.
  private var ticked: [String: CarTask] = [:]

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController
  ) {
    scene = templateApplicationScene
    controller = interfaceController
    let x = CarText(ar: CarSnapshot.load()?.ar ?? true)
    lectures.tabTitle = x.d(x.lecturesTab)
    lectures.tabImage = UIImage(systemName: "graduationcap")
    tasks.tabTitle = x.d(x.tasksTab)
    tasks.tabImage = UIImage(systemName: "checklist")
    calendar.tabTitle = x.d(x.calendarTab)
    calendar.tabImage = UIImage(systemName: "calendar")
    let tabs: [CPTemplate] = [lectures, tasks, calendar]
    let bar = CPTabBarTemplate(templates: x.mirrored ? Array(tabs.reversed()) : tabs)
    tabBar = bar
    shown = ["", "", ""]
    reload()
    interfaceController.setRootTemplate(bar, animated: false, completion: nil)
    // Reversed, the lectures tab is last: open on it all the same (iOS 16 and older open on the first).
    if #available(iOS 17.0, *), x.mirrored { bar.selectTemplate(lectures) }

    // The lecture labels (now, next, minutes left) change by the minute; a new snapshot shows up the same way.
    timer?.invalidate()
    let t = Timer(timeInterval: 60, repeats: true) { [weak self] _ in
      Task { @MainActor in self?.reload() }
    }
    RunLoop.main.add(t, forMode: .common)
    timer = t
  }

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didDisconnectInterfaceController interfaceController: CPInterfaceController
  ) {
    timer?.invalidate()
    timer = nil
    tabBar = nil
    controller = nil
    scene = nil
    ticked = [:]
  }

  private func reload() {
    let snap = CarSnapshot.load()
    let x = CarText(ar: snap?.ar ?? true)
    let now = Date()
    reloadLectures(snap, x, now)
    reloadTasks(snap, x, now)
    reloadCalendar(snap, x, now)
  }

  // MARK: - Lectures

  private func reloadLectures(_ snap: CarSnapshot?, _ x: CarText, _ now: Date) {
    var sections: [CPListSection] = []
    var emptyTitle = ""
    var emptySub = ""
    var key = ""
    let today = carDateKey(now)

    if let snap = snap, snap.hasTimetable == true {
      if let exams = snap.events.first(where: { $0.kind == "exam" && $0.isOn(today) }) {
        // The final exams: lectures have stopped; the portal gives each course an exam period.
        let items = snap.courses.map { l -> CPListItem in
          let item = CPListItem(text: x.d(l.title), detailText: x.d(l.exam.map { x.examPeriod($0) } ?? x.noExamPeriod), image: courseTile(l), accessoryImage: nil, accessoryType: .none)
          return item
        }
        sections = [CPListSection(items: items, header: x.d(x.examsUntil(exams.title, exams.end ?? exams.start)), sectionIndexTitle: nil)]
        key = "exam" + snap.courses.map { $0.code + ($0.exam ?? "") }.joined()
      } else if snap.isNoClassDay(now), let holiday = snap.holiday(on: today) {
        // A holiday: its name and when classes resume.
        emptyTitle = holiday.title
        if let back = snap.nextStudyDay(now) {
          emptySub = x.backOn(back, days: carDays(from: now, to: back))
        }
        key = "holiday" + emptyTitle + emptySub
      } else {
        let day = snap.today(now)
        if day.contains(where: { $0.1 != .done }) {
          let minute = carCalendar.component(.hour, from: now) * 60 + carCalendar.component(.minute, from: now)
          let total = day.count
          if let i = day.firstIndex(where: { $0.1 == .now }) {
            let l = day[i].0
            let item = lectureItem(l, detail: [x.range(l.startMin, l.endMin), l.roomText, x.endsIn(l.endMin - minute)], x: x)
            sections.append(CPListSection(items: [item], header: x.d(x.nowOf(i + 1, total)), sectionIndexTitle: nil))
          }
          let ahead = day.filter { $0.1 == .next || $0.1 == .later }
          if !ahead.isEmpty {
            var items: [CPListItem] = []
            var prevEnd: Int? = day.first(where: { $0.1 == .now })?.0.endMin
            for (l, state) in ahead {
              if let from = prevEnd, l.startMin - from >= 30 {
                let gap = CPListItem(text: x.d(x.free(l.startMin - from)), detailText: x.d(x.range(from, l.startMin)), image: UIImage(systemName: "clock"), accessoryImage: nil, accessoryType: .none)
                items.append(gap)
              }
              let extra = state == .next ? x.startsIn(l.startMin - minute) : (l.lab == true ? (l.kind ?? "") : "")
              items.append(lectureItem(l, detail: [x.range(l.startMin, l.endMin), l.roomText, extra], x: x))
              prevEnd = max(prevEnd ?? 0, l.endMin)
            }
            sections.append(CPListSection(items: items, header: x.d(x.later(ahead.count, lastEnd: ahead.map { $0.0.endMin }.max() ?? 0)), sectionIndexTitle: nil))
          }
          key = "today" + day.map { "\($0.0.code)\($0.0.start)\($0.0.roomText)\($0.1)" }.joined() + "\(minute)"
        } else if let next = snap.nextStudyDay(now) {
          let items = snap.lecturesOn(next).map { l in
            lectureItem(l, detail: [x.range(l.startMin, l.endMin), l.roomText, l.lab == true ? (l.kind ?? "") : ""], x: x)
          }
          sections = [CPListSection(items: items, header: x.d(x.dayHeader(next, now: now)), sectionIndexTitle: nil)]
          key = "next" + carDateKey(next) + snap.lecturesOn(next).map { "\($0.code)\($0.start)\($0.roomText)" }.joined()
        } else {
          emptyTitle = x.noneSoon
          key = "none"
        }
      }
    } else {
      emptyTitle = x.addTimetable
      key = "add"
    }

    key += x.ar ? "ar" : "en"
    if key == shown[0] { return }
    shown[0] = key
    lectures.emptyViewTitleVariants = emptyTitle.isEmpty ? [] : [x.d(emptyTitle)]
    lectures.emptyViewSubtitleVariants = emptySub.isEmpty ? [] : [x.d(emptySub)]
    lectures.updateSections(capped(sections))
  }

  private func lectureItem(_ l: CarLecture, detail: [String], x: CarText) -> CPListItem {
    let item = CPListItem(
      text: x.d(l.title),
      detailText: x.d(detail.filter { !$0.isEmpty }.joined(separator: " · ")),
      image: courseTile(l),
      accessoryImage: nil,
      accessoryType: .disclosureIndicator
    )
    item.handler = { [weak self] _, completion in
      Task { @MainActor in
        self?.showLecture(l)
        completion()
      }
    }
    return item
  }

  /// A lecture's details: time and state, room, instructor, section, absences and tasks due, with Navigate.
  private func showLecture(_ l: CarLecture) {
    let snap = CarSnapshot.load()
    let x = CarText(ar: snap?.ar ?? true)
    let now = Date()
    let minute = carCalendar.component(.hour, from: now) * 60 + carCalendar.component(.minute, from: now)
    let state = snap?.today(now).first(where: { $0.0.code == l.code && $0.0.start == l.start && $0.0.day == l.day })?.1
    var status = ""
    if state == .now { status = x.endsIn(l.endMin - minute) } else if state == .next { status = x.startsIn(l.startMin - minute) }
    var items = [x.info(x.time, [x.range(l.startMin, l.endMin), status].filter { !$0.isEmpty }.joined(separator: " · "))]
    if !l.roomText.isEmpty { items.append(x.info(x.room, l.roomText)) }
    if let who = l.instructor, !who.isEmpty { items.append(x.info(x.instructor, who)) }
    let section = [l.section.map { "\(x.sectionWord) \($0)" } ?? "", l.kind ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
    if !section.isEmpty { items.append(x.info(x.sectionTitle, section)) }
    if let a = snap?.car?.absence?.first(where: { $0.code == l.code }) {
      items.append(x.info(x.absenceTitle, x.absence(a)))
    }
    let due = snap.map { $0.openTasks(now).filter { $0.code == l.code } } ?? []
    items.append(x.info(x.tasksTitle, due.isEmpty ? x.noTasksForCourse : [x.tasksDue(due.count), due[0].title].joined(separator: " · ")))

    var actions: [CPTextButton] = []
    if !l.roomText.isEmpty {
      actions.append(CPTextButton(title: x.d(x.navigate), textStyle: .confirm) { [weak self] _ in
        Task { @MainActor in self?.navigate(to: l.roomText) }
      })
    }
    let info = CPInformationTemplate(title: x.d(l.title), layout: .twoColumn, items: Array(items.prefix(maxInfoItems)), actions: actions)
    controller?.pushTemplate(info, animated: true, completion: nil)
  }

  // MARK: - Tasks

  private func reloadTasks(_ snap: CarSnapshot?, _ x: CarText, _ now: Date) {
    let today = carDateKey(now)
    let tomorrow = carDateKey(carCalendar.date(byAdding: .day, value: 1, to: now) ?? now)
    let open = snap?.openTasks(now).filter { ticked[$0.id] == nil } ?? []
    func group(_ t: CarTask) -> Int? {
      if t.isOverdue(now) { return 0 }
      if t.date == today { return 1 }
      if t.date == tomorrow { return 2 }
      return nil
    }
    var groups: [[(CarTask, Bool)]] = [[], [], []]
    for t in open { if let g = group(t) { groups[g].append((t, false)) } }
    for t in ticked.values { if let g = group(t) { groups[g].append((t, true)) } }
    // A ticked task keeps its place in its group (by date and time, then title).
    groups = groups.map { rows in
      rows.sorted { a, b in (a.0.date ?? "9999", a.0.time ?? "99:99", a.0.title) < (b.0.date ?? "9999", b.0.time ?? "99:99", b.0.title) }
    }

    let key = groups.map { rows in
      rows.map { "\($0.0.id)\($0.0.title)\($0.0.date ?? "")\($0.0.time ?? "")\($0.1)" }.joined()
    }.joined(separator: "|") + (x.ar ? "ar" : "en") + "\(carCalendar.component(.hour, from: now))"
    if key == shown[1] { return }
    shown[1] = key

    let headers = [x.overdue, x.today, x.tomorrow]
    var sections: [CPListSection] = []
    for (i, rows) in groups.enumerated() where !rows.isEmpty {
      let items = rows.map { taskItem($0.0, done: $0.1, now: now, x: x) }
      sections.append(CPListSection(items: items, header: x.d(headers[i]), sectionIndexTitle: nil))
    }
    tasks.emptyViewTitleVariants = sections.isEmpty ? [x.d(x.noTasks)] : []
    tasks.emptyViewSubtitleVariants = sections.isEmpty ? [x.d(x.laterInApp)] : []
    tasks.updateSections(capped(sections))
  }

  private func taskItem(_ t: CarTask, done: Bool, now: Date, x: CarText) -> CPListItem {
    let overdue = !done && t.isOverdue(now)
    let detail: String
    if done {
      detail = t.repeats ? x.doneMoved : x.doneUndo
    } else {
      detail = [overdue ? x.overdue : "", x.taskWhen(t, now: now), t.code ?? "", t.bb == true ? x.fromBlackboard : ""]
        .filter { !$0.isEmpty }.joined(separator: " · ")
    }
    let color = done ? carTeal : (overdue ? UIColor(red: 1, green: 0.42, blue: 0.42, alpha: 1) : UIColor(carHex: t.bar) ?? .systemGray)
    let mark = UIImage(systemName: done ? "checkmark.circle.fill" : "circle")?.withTintColor(color, renderingMode: .alwaysOriginal)
    var kind: UIImage?
    if !done, t.kind == "quiz" { kind = UIImage(systemName: "timer")?.withTintColor(.systemYellow, renderingMode: .alwaysOriginal) }
    if !done, t.kind == "homework" { kind = UIImage(systemName: "doc.text")?.withTintColor(.systemGray, renderingMode: .alwaysOriginal) }
    let item = CPListItem(text: x.d(t.title), detailText: x.d(detail), image: mark, accessoryImage: kind, accessoryType: .none)
    item.handler = { [weak self] _, completion in
      Task { @MainActor in
        self?.toggle(t, x: x)
        completion()
      }
    }
    return item
  }

  /// Ticks a task off, or undoes a tick made in this session (not a repeating one: it has moved on).
  private func toggle(_ t: CarTask, x: CarText) {
    if ticked[t.id] != nil {
      if t.repeats { return }
      CarPending.add(id: t.id, done: false, date: t.date)
      ticked[t.id] = nil
    } else {
      CarPending.add(id: t.id, done: true, date: t.date)
      // A repeating task keeps its daily or weekly reminder (the app moves it on when it opens).
      let ids = t.repeats ? ["task-\(t.id)-snooze"] : ["task-\(t.id)", "task-\(t.id)-snooze"]
      UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids)
      ticked[t.id] = t
    }
    WidgetCenter.shared.reloadAllTimelines()
    shown[1] = ""
    reload()
  }

  // MARK: - Calendar

  private func reloadCalendar(_ snap: CarSnapshot?, _ x: CarText, _ now: Date) {
    let today = carDateKey(now)
    let events = snap?.events ?? []
    let closing = events.filter { $0.isClosing(today) }.sorted { ($0.end ?? "") < ($1.end ?? "") }
    let goingOn = events.filter { $0.isOn(today) && !$0.isClosing(today) }
    let coming = events.filter { $0.start > today }
    // No `car` part: the snapshot was written by an app version that doesn't send the car its calendar
    // (an over-the-air update made before the car screens, for one), not an empty calendar.
    let noData = snap?.car == nil
    let key = (closing + goingOn + coming).map { $0.title + $0.start }.joined() + today + (x.ar ? "ar" : "en") + (noData ? "-" : "")
    if key == shown[2] { return }
    shown[2] = key

    var sections: [CPListSection] = []
    for (header, list) in [(x.closing, closing), (x.goingOn, goingOn), (x.comingUp, coming)] where !list.isEmpty {
      let items = list.map { e -> CPListItem in
        let item = CPListItem(text: x.d(e.title), detailText: x.d(x.eventLine(e, today: today)), image: eventTile(e, closing: e.isClosing(today)), accessoryImage: nil, accessoryType: .disclosureIndicator)
        item.handler = { [weak self] _, completion in
          Task { @MainActor in
            self?.showEvent(e)
            completion()
          }
        }
        return item
      }
      sections.append(CPListSection(items: items, header: x.d(header), sectionIndexTitle: nil))
    }
    calendar.emptyViewTitleVariants = sections.isEmpty ? [x.d(noData ? x.openAppForCalendar : x.noEvents)] : []
    calendar.updateSections(capped(sections))
  }

  /// An academic calendar event; for the final exams, each course's exam period from the portal.
  private func showEvent(_ e: CarEvent) {
    let snap = CarSnapshot.load()
    let x = CarText(ar: snap?.ar ?? true)
    let today = carDateKey(Date())
    var items = [x.info(x.when, [x.span(e), x.eventLine(e, today: today)].joined(separator: " · "))]
    if e.kind == "exam", let snap = snap {
      for l in snap.courses {
        items.append(x.info(l.title, l.exam.map { x.examPeriod($0) } ?? x.noExamPeriod))
      }
    }
    let info = CPInformationTemplate(title: x.d(e.title), layout: .leading, items: Array(items.prefix(maxInfoItems)), actions: [])
    controller?.pushTemplate(info, animated: true, completion: nil)
  }

  // MARK: - Helpers

  /// Keeps a list within CarPlay's limits, which count items across all sections.
  private func capped(_ sections: [CPListSection]) -> [CPListSection] {
    var left = Int(CPListTemplate.maximumItemCount)
    var out: [CPListSection] = []
    for s in sections.prefix(Int(CPListTemplate.maximumSectionCount)) where left > 0 {
      let items = Array(s.items.prefix(left))
      left -= items.count
      out.append(CPListSection(items: items, header: s.header, sectionIndexTitle: nil))
    }
    return out
  }

  /// Directions in Maps to the building ("جامعة القصيم مبنى 5"), searched by name.
  private func navigate(to room: String) {
    let building = room.components(separatedBy: "·").first?.trimmingCharacters(in: .whitespaces) ?? ""
    let query = "جامعة القصيم " + (building.isEmpty ? room : building)
    var url = URLComponents()
    url.scheme = "maps"
    url.host = ""
    url.queryItems = [URLQueryItem(name: "daddr", value: query), URLQueryItem(name: "dirflg", value: "d")]
    guard let target = url.url else { return }
    scene?.open(target, options: nil, completionHandler: nil)
  }
}

// MARK: - Pictures

private let carTeal = UIColor(red: 0.235, green: 0.769, blue: 0.855, alpha: 1)
/// Rows on an information screen (CarPlay's guide allows about ten).
private let maxInfoItems = 10

private extension UIColor {
  convenience init?(carHex: String?) {
    guard let s = carHex, s.hasPrefix("#"), s.count == 7, let v = Int(s.dropFirst(), radix: 16) else { return nil }
    self.init(red: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
  }
}

/// "CS 101" → ("CS", "101"); "MATH201" → ("MATH", "201").
private func splitCode(_ code: String) -> (String, String) {
  let parts = code.split(separator: " ", maxSplits: 1).map(String.init)
  if parts.count == 2 { return (parts[0], parts[1]) }
  if let i = code.firstIndex(where: { $0.isNumber }), i != code.startIndex {
    return (String(code[..<i]), String(code[i...]))
  }
  return (code, "")
}

/// The course's tile: its code in two lines, dark on the course's soft colour (as in the app's timetable).
private func courseTile(_ l: CarLecture) -> UIImage {
  let size = CGSize(width: 44, height: 44)
  return UIGraphicsImageRenderer(size: size).image { _ in
    let rect = CGRect(origin: .zero, size: size)
    (UIColor(carHex: l.bg) ?? UIColor(red: 0.9, green: 0.91, blue: 0.95, alpha: 1)).setFill()
    UIBezierPath(roundedRect: rect, cornerRadius: 10).fill()
    let ink = UIColor(carHex: l.text) ?? .darkGray
    let (top, bottom) = splitCode(l.code)
    let style = NSMutableParagraphStyle()
    style.alignment = .center
    let topFont = UIFont.boldSystemFont(ofSize: top.count > 3 ? 11 : 13)
    let bottomFont = UIFont.systemFont(ofSize: 10)
    let topAttrs: [NSAttributedString.Key: Any] = [.font: topFont, .foregroundColor: ink, .paragraphStyle: style]
    let bottomAttrs: [NSAttributedString.Key: Any] = [.font: bottomFont, .foregroundColor: ink.withAlphaComponent(0.8), .paragraphStyle: style]
    if bottom.isEmpty {
      (top as NSString).draw(in: CGRect(x: 2, y: 14, width: 40, height: 16), withAttributes: topAttrs)
    } else {
      (top as NSString).draw(in: CGRect(x: 2, y: 8, width: 40, height: 16), withAttributes: topAttrs)
      (bottom as NSString).draw(in: CGRect(x: 2, y: 24, width: 40, height: 14), withAttributes: bottomAttrs)
    }
  }
}

/// A calendar event's tile: a white symbol on its kind's colour (the app's calendar uses the same kinds).
private func eventTile(_ e: CarEvent, closing: Bool) -> UIImage {
  let look: (String, UIColor) = {
    if closing { return ("clock", UIColor(red: 0.898, green: 0.282, blue: 0.302, alpha: 1)) }
    switch e.kind {
    case "holiday": return ("sun.max", UIColor(red: 0.133, green: 0.627, blue: 0.42, alpha: 1))
    case "exam": return ("doc.text", UIColor(red: 0.851, green: 0.467, blue: 0.024, alpha: 1))
    case "reg": return ("arrow.left.arrow.right", UIColor(red: 0.231, green: 0.51, blue: 0.965, alpha: 1))
    case "deadline": return ("clock", UIColor(red: 0.961, green: 0.62, blue: 0.043, alpha: 1))
    default: return ("graduationcap", UIColor(red: 0.055, green: 0.561, blue: 0.651, alpha: 1))
    }
  }()
  let size = CGSize(width: 44, height: 44)
  return UIGraphicsImageRenderer(size: size).image { _ in
    look.1.setFill()
    UIBezierPath(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: 10).fill()
    if let symbol = UIImage(systemName: look.0)?.withTintColor(.white, renderingMode: .alwaysOriginal) {
      symbol.draw(in: CGRect(x: 11, y: 11, width: 22, height: 22))
    }
  }
}

// MARK: - Data (the widget snapshot, src/lib/widgets.ts and src/lib/carData.ts)

private let appGroup = "group.net.qustudent.app"
private let snapshotKey = "snapshot"
private let pendingKey = "pendingToggles"

struct CarLecture: Codable {
  var code: String
  var name: String
  var section: String?
  var kind: String?
  var room: String?
  var instructor: String?
  var day: String
  var start: String
  var end: String
  var bg: String?
  var text: String?
  var bar: String?
  var lab: Bool?
  var exam: String?

  var startMin: Int { carMinutes(start) }
  var endMin: Int { carMinutes(end) }
  var roomText: String { room ?? "" }
  var title: String { name.isEmpty ? code : name }
}

struct CarTask: Codable {
  var id: String
  var title: String
  var date: String?
  var time: String?
  var code: String?
  var bar: String?
  var done: Bool
  var completedAt: String?
  var repeatRule: String?
  var notes: String?
  var kind: String?
  var bb: Bool?

  enum CodingKeys: String, CodingKey {
    case id, title, date, time, code, bar, done, completedAt, notes, kind, bb
    case repeatRule = "repeat"
  }

  var repeats: Bool { (repeatRule ?? "none") != "none" }

  /// When it is due: its time on its day, or the end of its day.
  func dueAt() -> Date? {
    guard let date = date, let day = carDate(date) else { return nil }
    if let time = time { return carCalendar.date(byAdding: .minute, value: carMinutes(time), to: day) }
    return carCalendar.date(byAdding: .day, value: 1, to: day)
  }

  func isOverdue(_ now: Date) -> Bool { !done && (dueAt().map { $0 < now } ?? false) }

  /// A repeating task's next date after the day it was ticked (daily +1, weekly +7).
  func nextDate(tickedAt: Date) -> String? {
    guard repeats, let date = date, let day = carDate(date) else { return nil }
    let step = repeatRule == "daily" ? 1 : 7
    let tickDay = carDateKey(tickedAt)
    var next = carCalendar.date(byAdding: .day, value: step, to: day) ?? day
    while carDateKey(next) <= tickDay { next = carCalendar.date(byAdding: .day, value: step, to: next) ?? next }
    return carDateKey(next)
  }
}

struct CarNoClass: Codable {
  var from: String
  var to: String?
}

struct CarAbsence: Codable {
  var code: String
  var absent: Double
  var total: Double
  var percent: Int
  var left: Double
  var level: String
}

struct CarEvent: Codable {
  var title: String
  /// 'YYYY-MM-DD'
  var start: String
  var end: String?
  var kind: String

  func isOn(_ today: String) -> Bool { start <= today && (end ?? start) >= today }
  /// An open window closing soon, as the app's calendar lists them ("مواعيد تُغلق").
  func isClosing(_ today: String) -> Bool { end != nil && kind != "holiday" && isOn(today) }
}

struct CarExtra: Codable {
  var alert: Bool?
  var absence: [CarAbsence]?
  var events: [CarEvent]?
}

struct CarSnapshot: Codable {
  var lang: String?
  var hasTimetable: Bool?
  var lectures: [CarLecture]?
  var noClass: [CarNoClass]?
  var tasks: [CarTask]?
  var car: CarExtra?

  var ar: Bool { lang != "en" }
  var events: [CarEvent] { (car?.events ?? []).sorted { $0.start < $1.start } }

  /// The app's snapshot with the ticks the app has not picked up yet laid over it (Store.swift load()).
  static func load() -> CarSnapshot? {
    guard let json = UserDefaults(suiteName: appGroup)?.string(forKey: snapshotKey),
          let data = json.data(using: .utf8),
          var snap = try? JSONDecoder().decode(CarSnapshot.self, from: data) else { return nil }
    let ticks = CarPending.all()
    if ticks.isEmpty { return snap }
    var tasks = snap.tasks ?? []
    for t in ticks {
      guard let i = tasks.firstIndex(where: { $0.id == t.id }), tasks[i].done != t.done, tasks[i].date == t.date else { continue }
      if t.done, let next = tasks[i].nextDate(tickedAt: carParseISO(t.at) ?? Date()) {
        tasks[i].date = next
        tasks[i].completedAt = t.at
      } else if t.done {
        tasks[i].done = true
        tasks[i].completedAt = t.at
      } else {
        tasks[i].done = false
        tasks[i].completedAt = nil
      }
    }
    snap.tasks = tasks
    return snap
  }

  func isNoClassDay(_ d: Date) -> Bool {
    let k = carDateKey(d)
    return (noClass ?? []).contains { k >= $0.from && ($0.to == nil || k <= $0.to!) }
  }

  /// The holiday going on today: the latest holiday event that began within today's no-class stretch
  /// (not an older one, so the weeks after classes end don't show the last holiday's name).
  func holiday(on today: String) -> CarEvent? {
    guard let range = (noClass ?? []).first(where: { today >= $0.from && ($0.to == nil || today <= $0.to!) }) else { return nil }
    return events.filter { $0.kind == "holiday" && $0.start <= today && $0.start >= range.from }.max { $0.start < $1.start }
  }

  func lecturesOn(_ d: Date) -> [CarLecture] {
    if isNoClassDay(d) { return [] }
    let key = carDayKey(d)
    return (lectures ?? []).filter { $0.day == key }.sorted { $0.startMin < $1.startMin }
  }

  func today(_ now: Date) -> [(CarLecture, CarState)] {
    let m = carCalendar.component(.hour, from: now) * 60 + carCalendar.component(.minute, from: now)
    var nextGiven = false
    return lecturesOn(now).map { l in
      if l.endMin <= m { return (l, .done) }
      if l.startMin <= m { return (l, .now) }
      if !nextGiven { nextGiven = true; return (l, .next) }
      return (l, .later)
    }
  }

  /// The next day (after today, within two weeks) that has lectures.
  func nextStudyDay(_ now: Date) -> Date? {
    for i in 1...14 {
      let d = carCalendar.date(byAdding: .day, value: i, to: carCalendar.startOfDay(for: now)) ?? now
      if !lecturesOn(d).isEmpty { return d }
    }
    return nil
  }

  /// Each course once (its lecture, or the section that has the exam period), by exam period.
  var courses: [CarLecture] {
    var seen: [String: CarLecture] = [:]
    for l in lectures ?? [] where seen[l.code] == nil || (seen[l.code]?.exam == nil && l.exam != nil) {
      seen[l.code] = l
    }
    return seen.values.sorted { (Int($0.exam ?? "") ?? Int.max, $0.name) < (Int($1.exam ?? "") ?? Int.max, $1.name) }
  }

  /// Open tasks (ticked ones leave at once), soonest first.
  func openTasks(_ now: Date) -> [CarTask] {
    (tasks ?? []).filter { !$0.done }.sorted { ($0.date ?? "9999", $0.time ?? "99:99") < ($1.date ?? "9999", $1.time ?? "99:99") }
  }
}

enum CarState { case done, now, next, later }

/// The widgets' queue of ticks for the app (Store.swift addPending): same key and format.
enum CarPending {
  struct Toggle: Codable {
    var id: String
    var done: Bool
    var date: String?
    var at: String?
  }

  static func all() -> [Toggle] {
    guard let json = UserDefaults(suiteName: appGroup)?.string(forKey: pendingKey), let data = json.data(using: .utf8) else { return [] }
    return (try? JSONDecoder().decode([Toggle].self, from: data)) ?? []
  }

  static func add(id: String, done: Bool, date: String?) {
    var list = all()
    list.append(Toggle(id: id, done: done, date: date, at: carISO.string(from: Date())))
    if let data = try? JSONEncoder().encode(list), let json = String(data: data, encoding: .utf8) {
      UserDefaults(suiteName: appGroup)?.set(json, forKey: pendingKey)
    }
  }
}

private let carCalendar: Calendar = {
  var c = Calendar(identifier: .gregorian)
  c.timeZone = TimeZone.current
  return c
}()

private let carISO: ISO8601DateFormatter = {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return f
}()

private func carParseISO(_ s: String?) -> Date? {
  guard let s = s else { return nil }
  return carISO.date(from: s) ?? ISO8601DateFormatter().date(from: s)
}

private func carMinutes(_ hhmm: String) -> Int {
  let p = hhmm.split(separator: ":")
  return (p.count > 0 ? Int(p[0]) ?? 0 : 0) * 60 + (p.count > 1 ? Int(p[1]) ?? 0 : 0)
}

private func carDateKey(_ d: Date) -> String {
  let c = carCalendar.dateComponents([.year, .month, .day], from: d)
  return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
}

/// 'YYYY-MM-DD' → that day at local midnight.
private func carDate(_ key: String) -> Date? {
  let p = key.split(separator: "-").compactMap { Int($0) }
  guard p.count == 3 else { return nil }
  return carCalendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
}

private func carDays(from: Date, to: Date) -> Int {
  carCalendar.dateComponents([.day], from: carCalendar.startOfDay(for: from), to: carCalendar.startOfDay(for: to)).day ?? 0
}

private func carDayKey(_ d: Date) -> String {
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][carCalendar.component(.weekday, from: d) - 1]
}

/// Whether CarPlay draws right to left. It follows the iPhone's language (the app itself runs in Arabic
/// whatever the iPhone's language, so its own layout direction says nothing about CarPlay's).
private func carRtl() -> Bool {
  guard let lang = Locale.preferredLanguages.first else { return false }
  return NSLocale.characterDirection(forLanguage: lang) == .rightToLeft
}

// MARK: - Text (same wording as the widgets and Android Auto, android/.../car/CarText.kt)

struct CarText {
  let ar: Bool
  private func t(_ a: String, _ e: String) -> String { ar ? a : e }

  /// A line kept in the app's direction (right to left in Arabic) whatever CarPlay's: wrapped in a
  /// Unicode isolate (RLI or LRI … PDI). CarPlay follows the iPhone's language, so on an English iPhone
  /// an Arabic line would otherwise be laid out left to right, its parts in the wrong order.
  func d(_ s: String) -> String { s.isEmpty ? s : (ar ? "\u{2067}" : "\u{2066}") + s + "\u{2069}" }

  /// An information row with both lines kept in the app's direction.
  func info(_ title: String, _ detail: String) -> CPInformationItem { CPInformationItem(title: d(title), detail: d(detail)) }

  /// CarPlay lays out the other way round from the app (an English iPhone with the app in Arabic, or
  /// the reverse): the tabs are then listed in reverse so they read in the app's order.
  var mirrored: Bool { carRtl() != ar }

  var lecturesTab: String { t("المحاضرات", "Lectures") }
  var tasksTab: String { t("المهام", "Tasks") }
  var calendarTab: String { t("التقويم", "Calendar") }

  var today: String { t("اليوم", "Today") }
  var tomorrow: String { t("غدًا", "Tomorrow") }
  var yesterday: String { t("أمس", "Yesterday") }
  var overdue: String { t("متأخرة", "Overdue") }
  var noneSoon: String { t("لا محاضرات في الأسبوعين القادمين", "No lectures in the next two weeks") }
  var addTimetable: String { t("أضف جدولك من التطبيق", "Add your timetable in the app") }

  func nowOf(_ i: Int, _ n: Int) -> String { t("الآن · المحاضرة \(i) من \(n)", "Now · lecture \(i) of \(n)") }
  func later(_ n: Int, lastEnd: Int) -> String {
    t("لاحقًا اليوم · \(lectures(n)) · آخرها \(ltr(clock(lastEnd)))", "Later today · \(lectures(n)) · last ends \(clock(lastEnd))")
  }
  func lectures(_ n: Int) -> String {
    if !ar { return n == 1 ? "1 lecture" : "\(n) lectures" }
    switch n {
    case 1: return "محاضرة واحدة"
    case 2: return "محاضرتان"
    case 3...10: return "\(n) محاضرات"
    default: return "\(n) محاضرة"
    }
  }
  func duration(_ mins: Int) -> String {
    if mins < 60 { return t("\(mins) د", "\(mins) min") }
    let h = mins / 60, m = mins % 60
    return m == 0 ? t("\(h) س", "\(h) h") : t("\(h) س \(m) د", "\(h) h \(m) min")
  }
  func endsIn(_ mins: Int) -> String { t("جارية الآن · تنتهي بعد \(duration(max(0, mins)))", "On now · ends in \(duration(max(0, mins)))") }
  func startsIn(_ mins: Int) -> String { t("التالية · تبدأ بعد \(duration(max(0, mins)))", "Next · starts in \(duration(max(0, mins)))") }
  func free(_ mins: Int) -> String { t("فراغ \(duration(mins))", "Free · \(duration(mins))") }

  func examsUntil(_ title: String, _ end: String) -> String { t("\(title) · حتى \(day(end))", "\(title) · until \(day(end))") }
  func examPeriod(_ p: String) -> String { t("فترة الاختبار \(p)", "Exam period \(p)") }
  var noExamPeriod: String { t("لا فترة اختبار في البوابة", "No exam period on the portal") }
  func backOn(_ d: Date, days: Int) -> String { t("تعود الدراسة \(day(carDateKey(d))) · \(inDays(days))", "Classes resume \(day(carDateKey(d))) · \(inDays(days))") }

  var time: String { t("الوقت", "Time") }
  var room: String { t("القاعة", "Room") }
  var instructor: String { t("المحاضر", "Instructor") }
  var sectionTitle: String { t("الشعبة", "Section") }
  var sectionWord: String { t("شعبة", "Section") }
  var absenceTitle: String { t("الغياب", "Absences") }
  var tasksTitle: String { t("المهام", "Tasks") }
  var navigate: String { t("ابدأ الملاحة", "Navigate") }
  func absence(_ a: CarAbsence) -> String {
    let level: String
    switch a.level {
    case "warning": level = t("تحذير", "Warning")
    case "danger": level = t("خطر", "Danger")
    case "exceeded": level = t("تم تجاوز الحد", "Limit exceeded")
    default: level = t("آمن", "Safe")
    }
    return t("\(num(a.absent)) من \(num(a.total)) ساعة · \(a.percent)% · متبقٍ \(num(a.left)) · \(level)",
             "\(num(a.absent)) of \(num(a.total)) hours · \(a.percent)% · \(num(a.left)) left · \(level)")
  }
  func tasksDue(_ n: Int) -> String {
    if !ar { return n == 1 ? "1 task due" : "\(n) tasks due" }
    switch n {
    case 1: return "مهمة واحدة مستحقة"
    case 2: return "مهمتان مستحقتان"
    case 3...10: return "\(n) مهام مستحقة"
    default: return "\(n) مهمة مستحقة"
    }
  }
  var noTasksForCourse: String { t("لا مهام مفتوحة لهذا المقرر", "No open tasks for this course") }

  var fromBlackboard: String { t("من Blackboard", "from Blackboard") }
  var doneUndo: String { t("تمّت · اضغط مرة أخرى للتراجع", "Done · tap again to undo") }
  var doneMoved: String { t("تمّت · تنتقل إلى موعدها القادم", "Done · moves to its next date") }
  var noTasks: String { t("لا مهام متأخرة أو لليوم وغدًا", "Nothing overdue, today or tomorrow") }
  var laterInApp: String { t("المهام الأبعد تجدها في التطبيق", "Later tasks are in the app") }

  /// "أمس 11:59 م", "11:59 م" (today), "غدًا", "الأحد 2:00 م"
  func taskWhen(_ task: CarTask, now: Date) -> String {
    guard let date = task.date, let d = carDate(date) else { return "" }
    let diff = carDays(from: now, to: d)
    let dayText: String
    switch diff {
    case 0: dayText = task.time == nil ? today : ""
    case 1: dayText = tomorrow
    case -1: dayText = yesterday
    case -6...6: dayText = dayName(d)
    default: dayText = shortDate(d)
    }
    let time = task.time.map { taskTime($0) } ?? ""
    return [dayText, time].filter { !$0.isEmpty }.joined(separator: " ")
  }

  var closing: String { t("يُغلق قريبًا", "Closing soon") }
  var goingOn: String { t("الآن", "Now") }
  var comingUp: String { t("القادم", "Coming up") }
  var noEvents: String { t("لا مواعيد قادمة في التقويم", "Nothing coming up in the calendar") }
  var openAppForCalendar: String { t("افتح التطبيق مرة ليظهر التقويم هنا", "Open the app once to see the calendar here") }
  var when: String { t("الموعد", "When") }

  func span(_ e: CarEvent) -> String {
    if let end = e.end, end != e.start { return "\(day(e.start)) – \(day(end))" }
    return day(e.start)
  }

  /// "اليوم آخر يوم", "يُغلق السبت 9 يناير · بعد 6 أيام", "بعد 14 يومًا", "حتى الخميس 7 يناير"
  func eventLine(_ e: CarEvent, today key: String) -> String {
    let now = carDate(key) ?? Date()
    if e.isClosing(key), let end = e.end {
      if end == key { return t("اليوم آخر يوم", "Last day today") }
      return t("يُغلق \(day(end)) · \(inDays(carDays(from: now, to: carDate(end) ?? now)))", "Closes \(day(end)) · \(inDays(carDays(from: now, to: carDate(end) ?? now)))")
    }
    if e.start > key { return inDays(carDays(from: now, to: carDate(e.start) ?? now)) }
    if let end = e.end { return t("حتى \(day(end))", "Until \(day(end))") }
    return today
  }

  func inDays(_ n: Int) -> String {
    if n <= 0 { return today }
    if n == 1 { return tomorrow }
    if !ar { return "in \(n) days" }
    if n == 2 { return "بعد يومين" }
    if n <= 10 { return "بعد \(n) أيام" }
    return "بعد \(n) يومًا"
  }

  /// "غدًا" / "الأحد · 7 ديسمبر"
  func dayHeader(_ d: Date, now: Date) -> String {
    if carDays(from: now, to: d) == 1 { return tomorrow }
    return "\(dayName(d)) · \(shortDate(d))"
  }

  /// "الأحد 7 ديسمبر" for 'YYYY-MM-DD'
  func day(_ key: String) -> String {
    guard let d = carDate(key) else { return key }
    return "\(dayName(d)) \(shortDate(d))"
  }

  func dayName(_ d: Date) -> String {
    let days = ar
      ? ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]
      : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    return days[carCalendar.component(.weekday, from: d) - 1]
  }

  func shortDate(_ d: Date) -> String {
    let months = ar
      ? ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
      : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    let c = carCalendar.dateComponents([.day, .month], from: d)
    return ar ? "\(c.day ?? 1) \(months[(c.month ?? 1) - 1])" : "\(months[(c.month ?? 1) - 1]) \(c.day ?? 1)"
  }

  /// "10:00" (12-hour clock, no AM/PM: how students read class times)
  func clock(_ minute: Int) -> String {
    let h = (minute / 60) % 24
    return String(format: "%d:%02d", h % 12 == 0 ? 12 : h % 12, minute % 60)
  }

  func range(_ start: Int, _ end: Int) -> String { ltr("\(clock(start))–\(clock(end))") }

  /// A task's time with ص/م (AM/PM)
  func taskTime(_ hhmm: String) -> String {
    let m = carMinutes(hhmm)
    return m < 12 * 60 ? t("\(clock(m)) ص", "\(clock(m)) AM") : t("\(clock(m)) م", "\(clock(m)) PM")
  }

  /// Keeps times and ranges left-to-right inside Arabic text.
  private func ltr(_ s: String) -> String { "\u{2066}\(s)\u{2069}" }

  /// 4 → "4", 4.5 → "4.5"
  private func num(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(format: "%.1f", v) }
}
