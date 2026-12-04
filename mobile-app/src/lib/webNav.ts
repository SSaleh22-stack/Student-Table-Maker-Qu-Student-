/**
 * Navigation rules for the websites shown inside the app (components/WebFrame). Kept free of React
 * Native imports so the tests can run them under plain Node.
 */

/**
 * The https address for a plain-http one, when the frame allows that https page; null otherwise.
 *
 * Some university pages redirect through plain http: signed out, stu-gate's offered-courses page
 * answers with a redirect to http://stu-gate.qu.edu.sa/qu/ui/home.faces. The allow-list only takes
 * https, so that hop used to send the student out to the phone's browser. The frame loads the https
 * version instead, which the site serves too.
 */
export const httpsUpgrade = (url: string, allow: (url: string) => boolean): string | null => {
  if (!/^http:\/\//i.test(url)) return null;
  const secure = `https://${url.slice('http://'.length)}`;
  return allow(secure) ? secure : null;
};
