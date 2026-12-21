/**
 * Notifications through Expo's push service (free): one HTTPS call reaches Android (Firebase) and
 * iPhone (Apple) alike. The texts match the app's own (mobile-app/src/lib/sectionAlerts.ts), and
 * `data` is the same, so a tap opens the same screen.
 *
 * Expo answers a send at once with a ticket per message; whether Firebase or Apple then delivered it
 * is in a receipt, asked for later (getReceipts).
 */
import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';
import { changeKey, changeNote, changeTitle, moreTitle, splitShown } from '../../mobile-app/src/lib/sectionWatch.ts';

const PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
/** The app's Android channel for these (created by the app before it registers). */
const CHANNEL_ID = 'sections';

const t = (lang, ar, en) => (lang === 'en' ? en : ar);

/** As the app shows them (mobile-app/src/lib/courses.ts ACTIVITY_EN). */
const ACTIVITY_EN = { نظري: 'Lecture', عملي: 'Lab', تدريب: 'Tutorial', تمارين: 'Exercises', مشروع: 'Project' };
const activityIn = (lang, a) => (a && lang === 'en' ? (ACTIVITY_EN[a.trim()] ?? a) : a);

export const isPushToken = (v) => typeof v === 'string' && /^Expo(nent)?PushToken\[[\w-]{10,200}\]$/.test(v);

/**
 * One message per change (up to 3; more are counted in the last one), in the student's language.
 * `keys`: the changes a message tells (changeKey), kept on the server and never sent to Expo.
 */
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
    data: { kind: 'section-watch' },
    keys: [changeKey(c)],
  }));
  if (rest.length) {
    out.push({
      title: moreTitle(rest.length, tt),
      body: [...new Set(rest.map((c) => displayCode(c.section.code)))].join(tt('، ', ', ')),
      data: { kind: 'section-watch' },
      keys: rest.map(changeKey),
    });
  }
  return out;
}

/**
 * Sends the messages to one phone. `result`: 'gone' when Expo says the app was removed (the token is
 * no longer valid), 'sent' when Expo took every message, otherwise 'failed'. `tickets`: Expo's answer
 * for each message, in order ({ id } when taken, { error } when not), empty when Expo wasn't reached.
 * @returns {Promise<{ result: 'sent' | 'gone' | 'failed', tickets: ({ id: string } | { error: string })[], error?: string }>}
 */
export async function sendPush(token, messages, accessToken, fetchImpl = fetch) {
  if (!messages.length) return { result: 'sent', tickets: [] };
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
        messages.map(({ title, body, data }) => ({ to: token, sound: 'default', priority: 'high', channelId: CHANNEL_ID, title, body, data })),
      ),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { result: 'failed', tickets: [], error: e?.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
  if (!res.ok) return { result: 'failed', tickets: [], error: `http-${res.status}` };
  const body = await res.json().catch(() => null);
  const data = Array.isArray(body?.data) ? body.data : [];
  const tickets = messages.map((_, i) => {
    const x = data[i];
    if (x?.status === 'ok' && typeof x.id === 'string') return { id: x.id };
    return { error: String(x?.details?.error ?? x?.message ?? 'no-ticket').slice(0, 60) };
  });
  if (tickets.some((x) => x.error === 'DeviceNotRegistered')) return { result: 'gone', tickets };
  return { result: tickets.every((x) => x.id) ? 'sent' : 'failed', tickets };
}

/**
 * What became of sent messages: for each ticket id Expo knows, 'ok' or the error Firebase or Apple
 * gave (e.g. DeviceNotRegistered, MessageRateExceeded, InvalidCredentials). Null when Expo wasn't
 * reached; ids it doesn't list aren't decided yet.
 * @returns {Promise<Record<string, string> | null>}
 */
export async function getReceipts(ids, accessToken, fetchImpl = fetch) {
  if (!ids.length) return {};
  try {
    const res = await fetchImpl(RECEIPTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ ids }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    const data = body?.data && typeof body.data === 'object' ? body.data : null;
    if (!data) return null;
    const out = {};
    for (const id of ids) {
      const r = data[id];
      if (!r) continue;
      out[id] = r.status === 'ok' ? 'ok' : String(r.details?.error ?? r.message ?? 'error').slice(0, 60);
    }
    return out;
  } catch {
    return null;
  }
}
