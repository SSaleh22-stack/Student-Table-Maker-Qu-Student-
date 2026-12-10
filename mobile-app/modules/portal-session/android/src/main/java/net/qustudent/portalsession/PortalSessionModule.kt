package net.qustudent.portalsession

import android.webkit.CookieManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the cookies the app's web views hold for a page (the student portal), so the section watch
 * on the server can read the offered courses page with the student's session after they signed in
 * on the phone. Page scripts can't see these cookies (HttpOnly); the web views' own cookie store can.
 * Android keeps one store for every web view in the app (CookieManager).
 */
class PortalSessionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PortalSession")

    /** "name=value; …" for `url`, or "" when there are none. */
    AsyncFunction("getCookiesAsync") { url: String ->
      if (!url.startsWith("https://")) return@AsyncFunction ""
      CookieManager.getInstance().getCookie(url) ?: ""
    }
  }
}
