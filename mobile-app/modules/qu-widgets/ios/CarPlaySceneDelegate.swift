import CarPlay
import Foundation

/// CarPlay: today's lectures (or the next study day's, once today's are over), each with its time and
/// room. Tapping a lecture that has a room opens Maps with directions to its building.
///
/// Used only when app.json turns CarPlay on (plugins/withCarApps.ts adds this scene and the entitlement
/// Apple granted). It reads the widget snapshot from the App Group, so it works without opening the app.
/// The rules follow targets/widgets/Store.swift and android/.../WidgetData.kt: keep them in step.
@objc(QUCarPlaySceneDelegate)
public final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private weak var scene: CPTemplateApplicationScene?
  private var list: CPListTemplate?
  private var timer: Timer?
  /// What the list shows now, to skip redraws that change nothing.
  private var shown = ""

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController
  ) {
    scene = templateApplicationScene
    let snap = CarSnapshot.load()
    let template = CPListTemplate(title: CarText(ar: snap?.ar ?? true).title, sections: [])
    list = template
    shown = ""
    reload()
    interfaceController.setRootTemplate(template, animated: false, completion: nil)

    // The lecture labels (now, next, ended) change by the minute; a new snapshot shows up the same way.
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
    list = nil
    scene = nil
  }

  private func reload() {
    guard let list = list else { return }
    let snap = CarSnapshot.load()
    let x = CarText(ar: snap?.ar ?? true)
    let now = Date()

    var header = ""
    var rows: [(CarLecture, CarState)] = []
    var empty = ""
    if let snap = snap, snap.hasTimetable == true {
      let today = snap.today(now)
      if today.contains(where: { $0.1 != .done }) {
        header = x.today
        rows = today
      } else if let day = snap.nextStudyDay(now) {
        header = x.dayHeader(day, now: now)
        rows = snap.lecturesOn(day).map { ($0, .later) }
      } else {
        empty = x.noneSoon
      }
    } else {
      empty = x.addTimetable
    }

    let key = header + empty + rows.map { "\($0.0.code)\($0.0.start)\($0.0.room ?? "")\($0.1)" }.joined()
    if key == shown { return }
    shown = key

    let items: [CPListItem] = rows.map { lecture, state in
      let detail = [x.range(lecture.startMin, lecture.endMin), lecture.room ?? "", x.state(state)]
        .filter { !$0.isEmpty }
        .joined(separator: " · ")
      let item = CPListItem(text: lecture.name.isEmpty ? lecture.code : lecture.name, detailText: detail)
      if let room = lecture.room, !room.isEmpty {
        item.handler = { [weak self] _, completion in
          Task { @MainActor in
            self?.navigate(to: room)
            completion()
          }
        }
      }
      return item
    }
    list.emptyViewTitleVariants = empty.isEmpty ? [] : [empty]
    list.updateSections(items.isEmpty ? [] : [CPListSection(items: items, header: header, sectionIndexTitle: nil)])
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

// MARK: - Data (the widget snapshot, src/lib/widgets.ts)

private let appGroup = "group.net.qustudent.app"
private let snapshotKey = "snapshot"

struct CarLecture: Codable {
  var code: String
  var name: String
  var room: String?
  var day: String
  var start: String
  var end: String

  var startMin: Int { carMinutes(start) }
  var endMin: Int { carMinutes(end) }
}

struct CarNoClass: Codable {
  var from: String
  var to: String?
}

enum CarState { case done, now, next, later }

struct CarSnapshot: Codable {
  var lang: String?
  var hasTimetable: Bool?
  var lectures: [CarLecture]?
  var noClass: [CarNoClass]?

  var ar: Bool { lang != "en" }

  static func load() -> CarSnapshot? {
    guard let json = UserDefaults(suiteName: appGroup)?.string(forKey: snapshotKey),
          let data = json.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(CarSnapshot.self, from: data)
  }

  func isNoClassDay(_ d: Date) -> Bool {
    let k = carDateKey(d)
    return (noClass ?? []).contains { k >= $0.from && ($0.to == nil || k <= $0.to!) }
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
}

private let carCalendar: Calendar = {
  var c = Calendar(identifier: .gregorian)
  c.timeZone = TimeZone.current
  return c
}()

private func carMinutes(_ hhmm: String) -> Int {
  let p = hhmm.split(separator: ":")
  return (p.count > 0 ? Int(p[0]) ?? 0 : 0) * 60 + (p.count > 1 ? Int(p[1]) ?? 0 : 0)
}

private func carDateKey(_ d: Date) -> String {
  let c = carCalendar.dateComponents([.year, .month, .day], from: d)
  return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
}

private func carDayKey(_ d: Date) -> String {
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][carCalendar.component(.weekday, from: d) - 1]
}

// MARK: - Text (same wording as the widgets, targets/widgets/Txt.swift)

struct CarText {
  let ar: Bool
  private func t(_ a: String, _ e: String) -> String { ar ? a : e }

  var title: String { t("محاضراتي", "My lectures") }
  var today: String { t("اليوم", "Today") }
  var tomorrow: String { t("غدًا", "Tomorrow") }
  var noneSoon: String { t("لا محاضرات في الأسبوعين القادمين", "No lectures in the next two weeks") }
  var addTimetable: String { t("أضف جدولك من التطبيق", "Add your timetable in the app") }

  func state(_ s: CarState) -> String {
    switch s {
    case .now: return t("الآن", "Now")
    case .next: return t("التالية", "Next")
    case .done: return t("انتهت", "Ended")
    case .later: return ""
    }
  }

  /// "10:00" (12-hour clock, no AM/PM: how students read class times)
  func clock(_ minute: Int) -> String {
    let h = (minute / 60) % 24
    return String(format: "%d:%02d", h % 12 == 0 ? 12 : h % 12, minute % 60)
  }

  func range(_ start: Int, _ end: Int) -> String { "\u{2066}\(clock(start))–\(clock(end))\u{2069}" }

  /// "غدًا" / "الأحد · 7 ديسمبر"
  func dayHeader(_ d: Date, now: Date) -> String {
    let tomorrowDate = carCalendar.date(byAdding: .day, value: 1, to: carCalendar.startOfDay(for: now)) ?? now
    if carCalendar.isDate(d, inSameDayAs: tomorrowDate) { return tomorrow }
    let days = ar
      ? ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]
      : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    let months = ar
      ? ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
      : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    let c = carCalendar.dateComponents([.weekday, .day, .month], from: d)
    let day = days[(c.weekday ?? 1) - 1]
    let date = ar ? "\(c.day ?? 1) \(months[(c.month ?? 1) - 1])" : "\(months[(c.month ?? 1) - 1]) \(c.day ?? 1)"
    return "\(day) · \(date)"
  }
}
