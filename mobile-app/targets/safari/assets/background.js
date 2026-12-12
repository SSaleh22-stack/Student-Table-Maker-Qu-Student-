/**
 * Safari extension background script. The content script (content.js, on the universities' portals
 * only) sends the sections here; they go to the extension's native handler
 * (SafariWebExtensionHandler.swift), which leaves them in the App Group for the app. Answers { ok }.
 */

/** The portals of src/lib/portal/universities.ts (tests/lib/safariHosts.test.ts keeps them in step). */
const PORTALS = [
  'stu-gate.qu.edu.sa',
  'eduportal.iu.edu.sa',
  'eserve.psau.edu.sa',
  'edugate.psu.edu.sa',
  'registration.ub.edu.sa',
  'myut.ut.edu.sa',
  'edugate.mu.edu.sa',
  'gate.uom.edu.sa',
  'portal.um.edu.sa',
  'registration.kku.edu.sa',
  'edugate.ksu.edu.sa',
  'gate.vision.edu.sa',
  'sis.amc.edu.sa',
  'portal.arabeast.edu.sa',
  'mygate.gc.edu.sa',
  'medgate.inaya.edu.sa',
  'edugate.fayha.edu.sa',
  'egate.jicollege.edu.sa',
  'edugate.rcjy.edu.sa',
];

const fromPortal = (url) => {
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && PORTALS.includes(u.hostname);
  } catch {
    return false;
  }
};

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== 'qu-import' || typeof message.courses !== 'string') return undefined;
  // Only the content script on the portal may send courses.
  const from = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
  if (!fromPortal(from)) return Promise.resolve({ ok: false });
  return browser.runtime
    .sendNativeMessage('net.qustudent.app', { type: 'import', courses: message.courses })
    .then(
      (reply) => ({ ok: !!(reply && reply.ok) }),
      () => ({ ok: false }),
    );
});
