import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchMessage } from '../src/swapMessages.js';

const posted = { code: 'CS222', want: { num: '5990' }, has: { num: '5989' } };

test('a direct swap names both sections, in the owner’s language', () => {
  const m = matchMessage({ lang: 'ar', has: { num: '5990' }, want: { num: '5989' } }, posted);
  assert.equal(m.title, 'وجدنا تبديلًا مباشرًا لشعبتك');
  assert.match(m.body, /الشعبة 5989 في CS 222 ويريد شعبتك 5990/);
  assert.deepEqual(m.data, { kind: 'swap' });
  assert.equal(matchMessage({ lang: 'en', has: { num: '5990' }, want: { num: '5989' } }, posted).title, 'A direct swap for your section');
});

test('an owner offering nothing hears that someone offers the section', () => {
  const m = matchMessage({ lang: 'ar', has: null, want: { num: '5989' } }, posted);
  assert.equal(m.title, 'أحدهم يعرض الشعبة التي تريدها');
  assert.match(m.body, /يعرض الشعبة 5989 في CS 222\./);
});
