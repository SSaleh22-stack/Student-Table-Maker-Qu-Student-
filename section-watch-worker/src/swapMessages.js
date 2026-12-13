/**
 * The push notification a new swap request sends to the owner of an older one it suits (./swaps.js).
 * Its own file so the tests can run it in Node (swaps.js needs the Workers runtime).
 */
import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';

const t = (lang, ar, en) => (lang === 'en' ? en : ar);

/** The notification to an older request's owner about a new one. */
export function matchMessage(older, posted) {
  const lang = older.lang;
  const code = displayCode(posted.code);
  const direct = !!(older.has && posted.want.num === older.has.num);
  return {
    title: direct ? t(lang, 'وجدنا تبديلًا مباشرًا لشعبتك', 'A direct swap for your section') : t(lang, 'أحدهم يعرض الشعبة التي تريدها', 'Someone offers the section you want'),
    body: direct
      ? t(lang, `طالب في مقرك يعرض الشعبة ${posted.has.num} في ${code} ويريد شعبتك ${older.has.num}. اضغط للتواصل معه.`, `A student on your campus offers section ${posted.has.num} of ${code} and wants your section ${older.has.num}. Tap to reach them.`)
      : t(lang, `طالب في مقرك يعرض الشعبة ${posted.has.num} في ${code}. اضغط للتواصل معه.`, `A student on your campus offers section ${posted.has.num} of ${code}. Tap to reach them.`),
    data: { kind: 'swap' },
  };
}
