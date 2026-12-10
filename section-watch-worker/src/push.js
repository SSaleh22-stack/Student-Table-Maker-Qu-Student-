/**
 * Notifications through Expo's push service (free): one HTTPS call reaches Android (Firebase) and
 * iPhone (Apple) alike. The texts match the app's own (mobile-app/src/lib/sectionAlerts.ts), and
 * `data` is the same, so a tap opens the same screen.
 */
import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';
import { changeNote, changeTitle, moreTitle, splitShown } from '../../mobile-app/src/lib/sectionWatch.ts';

const PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** The app's Android channel for these (created by the app before it registers). */
const CHANNEL_ID = 'sections';

const t = (lang, ar, en) => (lang === 'en' ? en : ar);

/** As the app shows them (mobile-app/src/lib/courses.ts ACTIVITY_EN). */
const ACTIVITY_EN = { نظري: 'Lecture', عملي: 'Lab', تدريب: 'Tutorial', تمارين: 'Exercises', مشروع: 'Project' };
const activityIn = (lang, a) => (a && lang === 'en' ? (ACTIVITY_EN[a.trim()] ?? a) : a);

export const isPushToken = (v) => typeof v === 'string' && /^Expo(nent)?PushToken\[[\w-]{10,200}\]$/.test(v);

/** One message per change (up to 3; more are counted in the last one), in the student's language. */
export function changeMessages(changes, lang) {
  const tt = (ar, en) => t(lang, ar, en);
  const { shown, rest } = splitShown(changes);
  const out = shown.map((c) => ({
    title: changeTitle(c, tt),
    body: [
      [`${tt('الشعبة', 'Section')} ${c.section.section}`, activityIn(lang, c.section.activity), c.section.name].filter(Boolean).join(' · '),
      changeNote(c, tt),
      c.event === 'changed' && c.section.instructor ? c.section.instructor : null,
    ]
      .filter(Boolean)
      .join('\n'),
    data: { kind: 'section-watch', signIn: false },
  }));
  if (rest.length) {
    out.push({
      title: moreTitle(rest.length, tt),
      body: [...new Set(rest.map((c) => displayCode(c.section.code)))].join(tt('، ', ', ')),
      data: { kind: 'section-watch', signIn: false },
    });
  }
  return out;
}

export const signedOutMessage = (lang) => ({
  title: t(lang, 'توقفت متابعة الشعب', 'Section watch paused'),
  body: t(
    lang,
    'انتهت جلستك في بوابة الطالب. سجّل دخولك مرة أخرى لنواصل متابعة الشعب.',
    'Your student portal session ended. Sign in again so we can keep watching your sections.',
  ),
  data: { kind: 'section-watch', signIn: true },
});

/** An hour without reaching the portal: the watch stopped, and signing in again starts it. */
export const lostMessage = (lang) => ({
  title: t(lang, 'انقطع الاتصال ببوابة الطالب', 'Lost connection to the student portal'),
  body: t(
    lang,
    'تعذّر الوصول إلى البوابة منذ ساعة، فتوقفت متابعة الشعب. سجّل دخولك في التطبيق لإعادة الاتصال.',
    "We couldn't reach the portal for an hour, so the section watch stopped. Sign in in the app to reconnect.",
  ),
  data: { kind: 'section-watch', signIn: true },
});

/**
 * Sends the messages to one phone. Returns 'gone' when Expo says the app was removed (the token is
 * no longer valid), otherwise 'sent' or 'failed'.
 * @returns {Promise<'sent' | 'gone' | 'failed'>}
 */
export async function sendPush(token, messages, accessToken, fetchImpl = fetch) {
  if (!messages.length) return 'sent';
  let res;
  try {
    res = await fetchImpl(PUSH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(
        messages.map((m) => ({ to: token, sound: 'default', priority: 'high', channelId: CHANNEL_ID, ...m })),
      ),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return 'failed';
  }
  if (!res.ok) return 'failed';
  const body = await res.json().catch(() => null);
  const tickets = Array.isArray(body?.data) ? body.data : [];
  if (tickets.some((x) => x?.details?.error === 'DeviceNotRegistered')) return 'gone';
  return tickets.some((x) => x?.status === 'ok') ? 'sent' : 'failed';
}
