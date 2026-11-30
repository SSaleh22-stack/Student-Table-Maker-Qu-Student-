/**
 * Safari extension background script. The content script (content.js, on stu-gate only) sends
 * the sections here; they go to the extension's native handler (SafariWebExtensionHandler.swift),
 * which leaves them in the App Group for the app. Answers { ok }.
 */
const PORTAL = 'https://stu-gate.qu.edu.sa/';

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== 'qu-import' || typeof message.courses !== 'string') return undefined;
  // Only the content script on the portal may send courses.
  const from = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
  if (!from.startsWith(PORTAL)) return Promise.resolve({ ok: false });
  return browser.runtime
    .sendNativeMessage('net.qustudent.app', { type: 'import', courses: message.courses })
    .then(
      (reply) => ({ ok: !!(reply && reply.ok) }),
      () => ({ ok: false }),
    );
});
