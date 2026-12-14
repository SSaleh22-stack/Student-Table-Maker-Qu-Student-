import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allowedOrigin, corsHeaders, MAX_TIMES, readQuery, sectionKey, webUniversity } from '../src/web.js';

const url = (path) => new URL(`https://x.workers.dev${path}`);

test('only the website and a local dev server may read the public routes from a browser', () => {
  assert.equal(allowedOrigin('https://qustudent.net'), 'https://qustudent.net');
  assert.equal(allowedOrigin('https://ssaleh22-stack.github.io'), 'https://ssaleh22-stack.github.io');
  assert.equal(allowedOrigin('http://localhost:5180'), 'http://localhost:5180');
  assert.equal(allowedOrigin('http://127.0.0.1:5180'), 'http://127.0.0.1:5180');
  assert.equal(allowedOrigin('https://qustudent.net.evil.com'), null);
  assert.equal(allowedOrigin('http://localhost.evil.com'), null);
  assert.equal(allowedOrigin(null), null);
  assert.deepEqual(corsHeaders('https://evil.com'), { Vary: 'Origin' });
  assert.equal(corsHeaders('https://qustudent.net')['Access-Control-Allow-Origin'], 'https://qustudent.net');
});

test('every university with a public page may be read, never Prince Sattam’s or an unknown one', () => {
  assert.equal(webUniversity('qu')?.id, 'qu');
  assert.equal(webUniversity('kku')?.id, 'kku');
  assert.equal(webUniversity('psau'), null);
  assert.equal(webUniversity('https://evil.com'), null);
  assert.equal(webUniversity(''), null);
});

test('each route takes the fields it needs', () => {
  assert.equal(readQuery('lists', url('/v1/offered/lists?u=ksu')).uni.id, 'ksu');
  assert.equal(readQuery('lists', url('/v1/offered/lists?u=psau')), null);
  assert.equal(readQuery('majors', url('/v1/offered/majors?u=qu&campus=1')), null);
  assert.deepEqual(readQuery('majors', url('/v1/offered/majors?u=qu&campus=1&degree=3')).campus, '1');
  const c = readQuery('courses', url(`/v1/offered/courses?u=qu&campus=1&degree=3&college=5&major=${encodeURIComponent('علوم الحاسب')}&campusLabel=x`));
  assert.deepEqual(c.pick, { campus: '1', degree: '3', collegeId: '5', major: 'علوم الحاسب', term: '' });
  assert.equal(c.campusLabel, 'x');
  assert.equal(readQuery('courses', url('/v1/offered/courses?u=qu&campus=1&degree=3&college=5')), null);
  assert.equal(readQuery('plan', url('/v1/offered/plan?u=qu&campus=1&degree=3&college=5&major=m')), null);
  assert.equal(readQuery('plan', url('/v1/offered/plan?u=qu&campus=1&degree=3&college=5&major=m&degreeLabel=d')).degreeLabel, 'd');
});

test('the times route takes 1 to MAX_TIMES sections, each code|section|activity', () => {
  const base = '/v1/offered/times?u=ksu&campus=1&degree=3&college=5&major=m&term=current';
  const key = sectionKey({ code: 'CSC 111', section: '12', activity: 'محاضرة' });
  assert.equal(key, 'CSC 111|12|محاضرة');
  assert.deepEqual(readQuery('times', url(`${base}&s=${encodeURIComponent(key)}&s=${encodeURIComponent(key)}`)).sections, [key]);
  assert.equal(readQuery('times', url(base)), null);
  assert.equal(readQuery('times', url(`${base.replace('&term=current', '')}&s=${encodeURIComponent(key)}`)), null);
  const many = Array.from({ length: MAX_TIMES + 1 }, (_, i) => `&s=${encodeURIComponent(`C|${i}|`)}`).join('');
  assert.equal(readQuery('times', url(base + many)), null);
});
