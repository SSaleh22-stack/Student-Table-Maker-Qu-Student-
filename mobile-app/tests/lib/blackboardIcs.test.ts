import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseIcs, parseIcsTime, parseLine, unescapeText, unfold } from '../../src/lib/blackboard/ics.ts';

const CRLF = '\r\n';

describe('unfold and parseLine', () => {
  test('folded lines are joined, blank lines dropped', () => {
    assert.deepEqual(unfold(`SUMMARY:Home${CRLF} work 1${CRLF}${CRLF}UID:a`), ['SUMMARY:Homework 1', 'UID:a']);
  });

  test('a byte order mark is ignored', () => {
    assert.deepEqual(unfold('﻿BEGIN:VCALENDAR'), ['BEGIN:VCALENDAR']);
  });

  test('parameters, quoted values with colons', () => {
    const p = parseLine('DTSTART;TZID="Asia/Riyadh";VALUE=DATE-TIME:20261205T235900');
    assert.deepEqual(p, { name: 'DTSTART', params: { TZID: 'Asia/Riyadh', VALUE: 'DATE-TIME' }, value: '20261205T235900' });
    assert.equal(parseLine('URL:https://lms.qu.edu.sa/x?a=1')?.value, 'https://lms.qu.edu.sa/x?a=1');
    assert.equal(parseLine('no colon here'), null);
  });

  test('text escapes', () => {
    assert.equal(unescapeText('a\\, b\\; c\\\\d\\nnext'), 'a, b; c\\d\nnext');
  });
});

describe('parseIcsTime', () => {
  test('UTC', () => {
    const t = parseIcsTime('20261205T205900Z');
    assert.equal(t?.allDay, false);
    assert.equal(t?.at.toISOString(), '2026-12-05T20:59:00.000Z');
  });

  test('Saudi time is UTC+3 whatever the name', () => {
    for (const zone of ['Asia/Riyadh', 'Arab Standard Time', '(GMT+03:00) Kuwait, Riyadh']) {
      assert.equal(parseIcsTime('20261205T235900', { TZID: zone })?.at.toISOString(), '2026-12-05T20:59:00.000Z', zone);
    }
  });

  test('another known zone goes through Intl', () => {
    // London is UTC+0 in December.
    assert.equal(parseIcsTime('20261205T120000', { TZID: 'Europe/London' })?.at.toISOString(), '2026-12-05T12:00:00.000Z');
  });

  test('all-day dates are local midnight', () => {
    const t = parseIcsTime('20261205', { VALUE: 'DATE' });
    assert.equal(t?.allDay, true);
    assert.equal(t?.at.getTime(), new Date(2026, 11, 5).getTime());
  });

  test('floating times are the phone clock', () => {
    assert.equal(parseIcsTime('20261205T080000')?.at.getTime(), new Date(2026, 11, 5, 8, 0).getTime());
  });

  test('rubbish is null', () => {
    assert.equal(parseIcsTime('tomorrow'), null);
    assert.equal(parseIcsTime('20261340T250000Z'), null);
  });
});

describe('parseIcs', () => {
  const file = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Blackboard//Learn//EN',
    'BEGIN:VEVENT',
    'UID:_123_1-due',
    'SUMMARY:Assignment 1\\, part A',
    'DESCRIPTION:Submit on Blackboard\\nCS102',
    'DTSTART:20261205T205900Z',
    'DTEND:20261205T205900Z',
    'CATEGORIES:CS102,Due',
    'BEGIN:VALARM',
    'SUMMARY:should not leak',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:all-day',
    'SUMMARY:Quiz',
    'DTSTART;VALUE=DATE:20261210',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join(CRLF);

  test('reads every event, ignoring alarms inside them', () => {
    const events = parseIcs(file);
    assert.equal(events.length, 2);
    const [a, b] = events;
    assert.equal(a.uid, '_123_1-due');
    assert.equal(a.summary, 'Assignment 1, part A');
    assert.equal(a.description, 'Submit on Blackboard\nCS102');
    assert.deepEqual(a.categories, ['CS102', 'Due']);
    assert.equal(a.start?.at.toISOString(), '2026-12-05T20:59:00.000Z');
    assert.equal(b.start?.allDay, true);
    assert.equal(b.end, undefined);
  });

  test('an empty or broken file gives no events', () => {
    assert.deepEqual(parseIcs(''), []);
    assert.deepEqual(parseIcs('<html>Login</html>'), []);
  });
});
