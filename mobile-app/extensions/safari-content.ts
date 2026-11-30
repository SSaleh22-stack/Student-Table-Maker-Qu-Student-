/**
 * Safari extension content script (iPhone / iPad), on stu-gate.qu.edu.sa only.
 *
 * The student signs in in Safari themselves. When the page shows offered sections, a button
 * "استيراد إلى QU Student" appears at the bottom; tapping it (or the extension's toolbar popup)
 * hands the sections to the app through the background script and the extension's native
 * handler (App Group), then opens qustudent://import-shared. The page is only read.
 *
 * Bundled with the course extractor into targets/safari/assets/content.js by
 * scripts/build-extractor.mjs. Run `npm run build:extractor` after changing it.
 */
import { extractCoursesFromDom } from '../../src/content/extractCourses';

declare const browser: {
  runtime: {
    sendMessage: (msg: unknown) => Promise<unknown>;
    onMessage: { addListener: (cb: (msg: unknown) => Promise<unknown> | undefined) => void };
  };
};

const APP_LINK = 'qustudent://import-shared';
const HOST_ID = 'qu-student-import';

const count = (): number => {
  try {
    return extractCoursesFromDom(document).length;
  } catch {
    return 0;
  }
};

/** Sends the sections to the app; true when the app has them. */
async function sendToApp(): Promise<{ ok: boolean; count: number }> {
  const courses = extractCoursesFromDom(document);
  if (courses.length === 0) return { ok: false, count: 0 };
  const reply = (await browser.runtime.sendMessage({ type: 'qu-import', courses: JSON.stringify(courses) })) as
    | { ok?: boolean }
    | undefined;
  return { ok: !!reply?.ok, count: courses.length };
}

const openApp = () => {
  window.location.href = APP_LINK;
};

let button: HTMLButtonElement | null = null;
let label: HTMLSpanElement | null = null;
/** The sections were just handed to the app: the next tap opens it. */
let sent = false;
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
    // Second tap after a send: open the app straight from the tap (Safari asks "Open in QU Student?").
    if (sent) {
      openApp();
      return;
    }
    button.disabled = true;
    label.textContent = 'جارٍ الإرسال إلى التطبيق…';
    try {
      const r = await sendToApp();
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

function refresh(): void {
  const n = count();
  if (n > 0) {
    ensureButton();
    if (button && label && !button.disabled && !sent) {
      label.textContent = `استيراد ${n} شعبة إلى QU Student`;
      button.style.display = '';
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
