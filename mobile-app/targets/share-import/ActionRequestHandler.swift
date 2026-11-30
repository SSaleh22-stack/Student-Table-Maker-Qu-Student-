import Foundation
import UniformTypeIdentifiers

/// Native side of the share-sheet action. Safari runs index.js in the page first; its results
/// arrive here (`{ count, courses: "<JSON array>" }` or `{ count: 0, reason }`). The sections are
/// left in the App Group for the app (src/lib/portal/sharedImport.ts reads and removes them), and
/// the answer goes back to index.js's finalize(): `{ ok, count }` or `{ ok: false, reason }`.
/// Keys must match src/lib/portal/sharedImport.ts and targets/safari.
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

class ActionRequestHandler: NSObject, NSExtensionRequestHandling {
  func beginRequest(with context: NSExtensionContext) {
    let propertyList = UTType.propertyList.identifier
    let provider = (context.inputItems as? [NSExtensionItem] ?? [])
      .flatMap { $0.attachments ?? [] }
      .first { $0.hasItemConformingToTypeIdentifier(propertyList) }

    guard let provider else {
      context.completeRequest(returningItems: [], completionHandler: nil)
      return
    }

    provider.loadItem(forTypeIdentifier: propertyList, options: nil) { item, _ in
      let results = (item as? NSDictionary)?[NSExtensionJavaScriptPreprocessingResultsKey] as? [String: Any]
      let count = (results?["count"] as? NSNumber)?.intValue ?? 0

      var answer: [String: Any]
      if count > 0, let courses = results?["courses"] as? String, savePendingImport(courses) {
        answer = ["ok": true, "count": count]
      } else {
        answer = ["ok": false, "reason": results?["reason"] as? String ?? "error"]
      }

      let out = NSExtensionItem()
      out.attachments = [
        NSItemProvider(
          item: [NSExtensionJavaScriptFinalizeArgumentKey: answer] as NSDictionary,
          typeIdentifier: propertyList
        ),
      ]
      context.completeRequest(returningItems: [out], completionHandler: nil)
    }
  }
}
