import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  applySetCookies,
  cookieHeader,
  fetchOffered,
  isSignInUrl,
  OFFERED_COURSES_URL,
  parseCookieHeader,
  readOffered,
} from '../src/portal.js';
import { LOST_AFTER_MS, noteFailure } from '../src/failures.js';
import { changeMessages, isPushToken, lostMessage, signedOutMessage } from '../src/push.js';

/** A page in the portal's 2026 card layout, one section per entry. */
const cardsPage = (sections, { logout = true } = {}) => `<!doctype html><html><body>
${logout ? '<a href="/qu/logout.faces">تسجيل الخروج</a>' : ''}
<form id="myForm">
${sections
  .map(
    (s, i) => `<article class="tcCrs"><div class="ocSRow">
  <span id="myForm:offeredCoursesTable:${i}:code">${s.code}</span>
  <span id="myForm:offeredCoursesTable:${i}:name">${s.name ?? s.code}</span>
  <span id="myForm:offeredCoursesTable:${i}:sec">${s.section}</span>
  <span id="myForm:offeredCoursesTable:${i}:act">${s.activity ?? 'نظري'}</span>
  <span id="myForm:offeredCoursesTable:${i}:stT">${s.status === 'closed' ? 'مغلقة' : 'مفتوحة'}</span>
  <input type="hidden" id="myForm:offeredCoursesTable:${i}:section" value=" ${s.section} @t 08:00 ص - 09:40 ص @r 5132 كلية العلوم" />
</div></article>`,
  )
  .join('\n')}
</form></body></html>`;

const res = (status, { body = '', headers = {}, cookies = [] } = {}) => {
  const h = new Headers(headers);
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => h.get(k), getSetCookie: () => cookies },
    text: async () => body,
  };
};

describe('readOffered', () => {
  test('reads the sections and their status from the card layout', () => {
    const r = readOffered(
      cardsPage([
        { code: 'STAT201', section: '01', status: 'open' },
        { code: 'STAT201', section: '02', status: 'closed' },
      ]),
      OFFERED_COURSES_URL,
    );
    assert.equal(r.kind, 'ok');
    assert.deepEqual(
      r.courses.map((c) => [c.code, c.section, c.status, c.activity]),
      [
        ['STAT201', '01', 'open', 'نظري'],
        ['STAT201', '02', 'closed', 'نظري'],
      ],
    );
  });

  test('leaves no `window` behind and keeps the logs quiet', () => {
    const before = 'window' in globalThis;
    const log = console.log;
    readOffered(cardsPage([{ code: 'CS101', section: '1', status: 'open' }]), OFFERED_COURSES_URL);
    assert.equal('window' in globalThis, before);
    assert.equal(console.log, log);
  });

  test('a login form or a sign-in address means signed out', () => {
    assert.equal(readOffered('<form><input type="password"></form>', OFFERED_COURSES_URL).kind, 'signedOut');
    assert.equal(readOffered(cardsPage([]), 'https://myqu.qu.edu.sa/login').kind, 'signedOut');
  });

  test('signed in but no sections is "empty"; no log-out link either is signed out', () => {
    assert.equal(readOffered(cardsPage([]), OFFERED_COURSES_URL).kind, 'empty');
    assert.equal(readOffered(cardsPage([], { logout: false }), OFFERED_COURSES_URL).kind, 'signedOut');
  });
});

describe('cookies', () => {
  test('parse and print', () => {
    const jar = parseCookieHeader('JSESSIONID=abc; lb=x=y ;bad; =nope');
    assert.deepEqual([...jar], [['JSESSIONID', 'abc'], ['lb', 'x=y']]);
    assert.equal(cookieHeader(jar), 'JSESSIONID=abc; lb=x=y');
  });

  test('Set-Cookie renews, deletes, and ignores other hosts', () => {
    const jar = parseCookieHeader('JSESSIONID=old; gone=1');
    applySetCookies(
      jar,
      [
        'JSESSIONID=new; Path=/; HttpOnly; Secure',
        'gone=; Max-Age=0',
        'shared=1; Domain=.qu.edu.sa',
        'other=1; Domain=lms.qu.edu.sa',
      ],
      'stu-gate.qu.edu.sa',
    );
    assert.deepEqual(Object.fromEntries(jar), { JSESSIONID: 'new', shared: '1' });
    applySetCookies(jar, ['myqu=1'], 'myqu.qu.edu.sa');
    assert.equal(jar.has('myqu'), false);
  });

  test('sign-in addresses', () => {
    assert.equal(isSignInUrl('https://myqu.qu.edu.sa/'), true);
    assert.equal(isSignInUrl('https://www.iam.gov.sa/authservice'), true);
    assert.equal(isSignInUrl('https://stu-gate.qu.edu.sa/qu/login.faces'), true);
    assert.equal(isSignInUrl(OFFERED_COURSES_URL), false);
  });
});

describe('fetchOffered', () => {
  test('sends the session, keeps a renewed cookie, reads the page', async () => {
    const seen = [];
    const fake = async (url, init) => {
      seen.push([url, init.headers.Cookie]);
      return res(200, { body: cardsPage([{ code: 'CS101', section: '1', status: 'open' }]), cookies: ['JSESSIONID=renewed'] });
    };
    const r = await fetchOffered('JSESSIONID=abc', fake);
    assert.equal(r.kind, 'ok');
    assert.equal(r.cookies, 'JSESSIONID=renewed');
    assert.deepEqual(seen, [[OFFERED_COURSES_URL, 'JSESSIONID=abc']]);
  });

  test('follows a redirect on stu-gate with the cookies it set', async () => {
    const fake = async (url, init) =>
      url === OFFERED_COURSES_URL
        ? res(302, { headers: { location: '/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces?x=1' }, cookies: ['step=2'] })
        : res(200, { body: init.headers.Cookie.includes('step=2') ? cardsPage([{ code: 'A1', section: '1' }]) : '' });
    const r = await fetchOffered('JSESSIONID=abc', fake);
    assert.equal(r.kind, 'ok');
  });

  test('a redirect to MyQU or Nafath means signed out, and the session is never sent there', async () => {
    let calls = 0;
    const fake = async () => {
      calls++;
      return res(302, { headers: { location: 'https://myqu.qu.edu.sa/login' } });
    };
    assert.equal((await fetchOffered('JSESSIONID=abc', fake)).kind, 'signedOut');
    assert.equal(calls, 1);
  });

  test('a plain-http hop on the portal is taken over https, so the session never goes in the clear', async () => {
    const seen = [];
    const fake = async (url) => {
      seen.push(url);
      return url === OFFERED_COURSES_URL
        ? res(302, { headers: { location: 'http://stu-gate.qu.edu.sa/qu/ui/home.faces' } })
        : res(302, { headers: { location: 'https://myqu.qu.edu.sa' } });
    };
    assert.equal((await fetchOffered('JSESSIONID=abc', fake)).kind, 'signedOut');
    assert.deepEqual(seen, [OFFERED_COURSES_URL, 'https://stu-gate.qu.edu.sa/qu/ui/home.faces']);
  });

  test('network trouble and server errors fail (tried again later)', async () => {
    assert.equal((await fetchOffered('a=1', async () => res(503))).kind, 'failed');
    assert.equal(
      (
        await fetchOffered('a=1', async () => {
          throw new TypeError('fetch failed');
        })
      ).kind,
      'failed',
    );
  });
});

describe('push messages', () => {
  const s = (code, section, activity = 'نظري') => ({ code, name: 'الإحصاء', section, activity });

  const opened = (section) => ({ event: 'opened', section });

  test('one message per change, in the language asked', () => {
    const [m] = changeMessages([opened(s('STAT201', '02', 'عملي'))], 'en');
    assert.equal(m.title, 'A section opened in STAT 201');
    assert.equal(m.body, 'Section 02 · Lab · الإحصاء');
    assert.deepEqual(m.data, { kind: 'section-watch', signIn: false });
    assert.equal(changeMessages([opened(s('STAT201', '02'))], 'ar')[0].title, 'فُتحت شعبة في STAT 201');
    assert.equal(changeMessages([{ event: 'closed', section: s('STAT201', '02') }], 'ar')[0].title, 'أُغلقت شعبة في STAT 201');
  });

  test('a changed section says what changed, and who teaches it now', () => {
    const before = { ...s('STAT201', '02'), days: ['Sun'], startTime: '08:00', endTime: '09:00', instructor: 'أ. سعد' };
    const now = { ...before, instructor: 'د. علي' };
    const [m] = changeMessages([{ event: 'changed', section: now, before }], 'ar');
    assert.equal(m.title, 'تغيّرت شعبة في STAT 201');
    assert.equal(m.body, 'الشعبة 02 · نظري · الإحصاء\nتغيّر المدرّس\nد. علي');
  });

  test('more than three: two, then one that counts the rest', () => {
    const msgs = changeMessages([s('A1', '1'), s('B1', '1'), s('C1', '1'), s('C1', '2')].map(opened), 'ar');
    assert.equal(msgs.length, 3);
    assert.equal(msgs[2].title, '2 تغييرات أخرى في الشعب');
  });

  test('signed out message opens sign-in', () => {
    assert.equal(signedOutMessage('ar').data.signIn, true);
  });

  test('push token shape', () => {
    assert.equal(isPushToken('ExponentPushToken[abcDEF123_-xyz]'), true);
    assert.equal(isPushToken('https://evil'), false);
  });
});

describe('an hour without the portal', () => {
  test('failures in a row stay "failed" for an hour, then the watch stops and drops the session', () => {
    const w = { state: 'ok', cookie: 'sealed' };
    const t0 = 1_000_000;
    assert.equal(noteFailure(w, t0, 'network'), false);
    assert.equal(noteFailure(w, t0 + 30 * 60_000, 'network'), false);
    assert.equal(w.state, 'failed');
    assert.equal(w.cookie, 'sealed');
    assert.equal(noteFailure(w, t0 + LOST_AFTER_MS, 'http-502'), true);
    assert.equal(w.state, 'lost');
    assert.equal(w.cookie, undefined);
    assert.equal(w.failingSince, undefined);
  });

  test('the alert opens sign-in', () => {
    assert.equal(lostMessage('ar').title, 'انقطع الاتصال ببوابة الطالب');
    assert.equal(lostMessage('en').data.signIn, true);
  });
});
