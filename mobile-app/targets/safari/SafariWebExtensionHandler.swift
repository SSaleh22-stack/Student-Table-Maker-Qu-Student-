import Foundation
import SafariServices

/// Native side of the Safari extension. background.js sends
/// `{ type: "import", courses: "<JSON array>" }`; the sections are left in the App Group for the
/// app (src/lib/portal/sharedImport.ts reads and removes them), and the answer is `{ ok: Bool }`.
/// Keys must match src/lib/portal/sharedImport.ts and targets/share-import.
private let appGroup = "group.net.qustudent.app"
private let pendingKey = "pendingCourseImport"

/// Saves `{ "at": <ms since 1970>, "courses": [...] }`; false when the courses are not a JSON array.
private func savePendingImport(_ coursesJSON: String) -> Bool {
  guard
    let data = coursesJSON.data(using: .utf8),
    let courses = try? JSONSerialization.jsonObject(with: data) as? [Any],
    !courses.isEmpty,
    let payload = try? JSONSerialization.data(withJSONObject: [
      "at": Int(Date().timeIntervalSince1970 * 1000),
      "courses": courses,
    ]),
    let text = String(data: payload, encoding: .utf8),
    let defaults = UserDefaults(suiteName: appGroup)
  else { return false }
  defaults.set(text, forKey: pendingKey)
  return true
}

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
  func beginRequest(with context: NSExtensionContext) {
    let item = context.inputItems.first as? NSExtensionItem
    let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any]

    var ok = false
    if message?["type"] as? String == "import", let courses = message?["courses"] as? String {
      ok = savePendingImport(courses)
    }

    let response = NSExtensionItem()
    response.userInfo = [SFExtensionMessageKey: ["ok": ok]]
    context.completeRequest(returningItems: [response], completionHandler: nil)
  }
}
