/**
 * Safari extension content script (iPhone / iPad), on the universities' portals only (QU's
 * stu-gate.qu.edu.sa and the others of src/lib/portal/universities.ts; manifest.json lists them).
 *
 * The student signs in in Safari themselves. When the page shows offered sections, a button
 * "استيراد إلى QU Student" appears at the bottom; tapping it (or the extension's toolbar popup)
 * hands the sections to the app through the background script and the extension's native
 * handler (App Group), then opens qustudent://import-shared. The page is only read.
 *
 * Bundled with the course extractor into targets/safari/assets/content.js by
 * scripts/build-extractor.mjs. Run `npm run build:extractor` after changing it.
 */
import { extractCoursesFromDom, fillSectionTimes } from '../../src/content/extractCourses';

declare const browser: {
  runtime: {
    sendMessage: (msg: unknown) => Promise<unknown>;
    onMessage: { addListener: (cb: (msg: unknown) => Promise<unknown> | undefined) => void };
  };
};

/** The app's import screen. `h` changes on every hand-off, so a screen already open reloads (iPad Split View). */
const appLink = () => `qustudent://import-shared?h=${Date.now()}`;
const HOST_ID = 'qu-student-import';

/** The sections on the page now, and the same as JSON (what is sent, and how a change is noticed). */
function current(): { count: number; json: string } {
  try {
    const courses = extractCoursesFromDom(document);
    return { count: courses.length, json: JSON.stringify(courses) };
  } catch {
    return { count: 0, json: '[]' };
  }
}

const count = (): number => current().count;

/**
 * Sends the sections to the app; ok when the app has them. Where the page leaves the times out of its
 * rows (King Saud's portal), they are asked for first, section by section (onProgress).
 */
async function sendToApp(onProgress?: (done: number, total: number) => void): Promise<{ ok: boolean; count: number }> {
  const now = current();
  if (now.count === 0) return { ok: false, count: 0 };
  let payload = now.json;
  const courses = JSON.parse(now.json) as Parameters<typeof fillSectionTimes>[0];
  if (courses.some((c) => c.__details)) {
    try {
      payload = JSON.stringify((await fillSectionTimes(courses, onProgress)).courses);
    } catch {
      // Sent without the times the portal didn't give.
    }
  }
  const reply = (await browser.runtime.sendMessage({ type: 'qu-import', courses: payload })) as
    | { ok?: boolean }
    | undefined;
  if (reply?.ok) sentJson = now.json;
  return { ok: !!reply?.ok, count: now.count };
}

const openApp = () => {
  window.location.href = appLink();
};

let button: HTMLButtonElement | null = null;
let label: HTMLSpanElement | null = null;
/** The sections were just handed to the app: the next tap opens it (while the table is unchanged). */
let sent = false;
/** What was last handed to the app. */
let sentJson = '';
let sentTimer: ReturnType<typeof setTimeout> | undefined;

function ensureButton(): void {
  if (button || !document.body) return;
  const host = document.createElement('div');
  host.id = HOST_ID;
  // A shadow root keeps the portal's styles off the button (and ours off the portal).
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    button {
      position: fixed; z-index: 2147483647; left: 50%; transform: translateX(-50%);
      bottom: calc(16px + env(safe-area-inset-bottom, 0px));
      display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 32px);
      padding: 13px 20px; border: 0; border-radius: 999px;
      background: #0E7490; color: #fff; box-shadow: 0 8px 24px rgba(14, 116, 144, .35);
      font: 600 15px/1.2 -apple-system, "SF Arabic", system-ui, sans-serif; direction: rtl;
      -webkit-tap-highlight-color: transparent; cursor: pointer;
    }
    button:active { opacity: .85; }
    button[disabled] { opacity: .7; }
    svg { flex: none; }
  `;
  button = document.createElement('button');
  button.type = 'button';
  button.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>';
  label = document.createElement('span');
  button.appendChild(label);
  button.addEventListener('click', async () => {
    if (!button || !label) return;
    // Second tap after a send, same table: open the app straight from the tap (Safari asks
    // "Open in QU Student?"). A table that changed since (another semester) is sent again.
    if (sent) {
      if (current().json === sentJson) {
        openApp();
        return;
      }
      resetSent();
    }
    button.disabled = true;
    label.textContent = 'جارٍ الإرسال إلى التطبيق…';
    try {
      const r = await sendToApp((done, total) => {
        if (label) label.textContent = `جارٍ قراءة أوقات الشعب: ${done} من ${total}…`;
      });
      if (r.ok) {
        sent = true;
        label.textContent = 'تم الإرسال. اضغط لفتح QU Student';
        // Usually opens right away; when Safari wants a fresh tap, the button asks for it.
        openApp();
        clearTimeout(sentTimer);
        sentTimer = setTimeout(() => {
          sent = false;
          refresh();
        }, 60000);
      } else {
        label.textContent = 'تعذّر الإرسال. حاول مرة أخرى';
        setTimeout(refresh, 4000);
      }
    } catch {
      label.textContent = 'تعذّر الإرسال. حاول مرة أخرى';
      setTimeout(refresh, 4000);
    } finally {
      button.disabled = false;
    }
  });
  root.append(style, button);
  document.documentElement.appendChild(host);
}

function resetSent(): void {
  sent = false;
  clearTimeout(sentTimer);
}

function refresh(): void {
  const now = current();
  // The portal swapped its table (another semester or filter): the button offers the new one.
  if (sent && now.json !== sentJson) resetSent();
  if (now.count > 0) {
    ensureButton();
    if (button && label) {
      button.style.display = '';
      if (!button.disabled && !sent) label.textContent = `استيراد ${now.count} شعبة إلى QU Student`;
    }
  } else if (button) {
    button.style.display = 'none';
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
refresh();
// The portal swaps its table without reloading the page.
new MutationObserver((records) => {
  // Our own button changing is not a reason to scan again.
  if (records.every((r) => (r.target as Element).id === HOST_ID)) return;
  clearTimeout(timer);
  timer = setTimeout(refresh, 700);
}).observe(document.documentElement, { childList: true, subtree: true });

// The toolbar popup asks how many sections the page has, and can start the import.
browser.runtime.onMessage.addListener((msg) => {
  const m = msg as { type?: string } | null;
  if (m?.type === 'qu-status') return Promise.resolve({ count: count() });
  // The popup opens the app itself, on the student's tap.
  if (m?.type === 'qu-run') return sendToApp().catch(() => ({ ok: false, count: 0 }));
  return undefined;
});
