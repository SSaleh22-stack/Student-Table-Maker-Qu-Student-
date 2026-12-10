import ExpoModulesCore
import WebKit

/**
 Reads the cookies the app's web views hold for a page (the student portal), so the section watch on
 the server can read the offered courses page with the student's session after they signed in on the
 phone. Page scripts can't see these cookies (HttpOnly); the web views' own cookie store can.
 react-native-webview keeps them in the default website data store, shared by every web view.
 */
public final class PortalSessionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PortalSession")

    /// "name=value; …" for `url`, or "" when there are none.
    AsyncFunction("getCookiesAsync") { (urlString: String, promise: Promise) in
      guard let url = URL(string: urlString), url.scheme == "https", let host = url.host?.lowercased() else {
        promise.resolve("")
        return
      }
      let path = url.path.isEmpty ? "/" : url.path
      DispatchQueue.main.async {
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
          let now = Date()
          let matching = cookies.filter { cookie in
            let domain = cookie.domain.lowercased()
            let bare = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain
            // A cookie set with a Domain attribute (stored with a leading dot) reaches subdomains too.
            let domainMatches = domain.hasPrefix(".") ? (host == bare || host.hasSuffix("." + bare)) : host == domain
            let pathMatches = path.hasPrefix(cookie.path)
            let alive = cookie.expiresDate.map { $0 > now } ?? true
            return domainMatches && pathMatches && alive
          }
          promise.resolve(matching.map { "\($0.name)=\($0.value)" }.joined(separator: "; "))
        }
      }
    }
  }
}
