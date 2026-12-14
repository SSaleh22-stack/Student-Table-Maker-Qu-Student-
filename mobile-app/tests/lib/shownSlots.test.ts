import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { detailsOfShownSlots } from '../../../src/content/extractCourses.ts';

/**
 * A page saved in Chrome (⋮ → Download) has no hidden inputs, so the card layout's times come from
 * what each section shows: <b>days</b><span>time</span><span class="rm">· <bdi>room</bdi></span>.
 * They become the hidden "section" field's format, which the reader already parses.
 */
describe('detailsOfShownSlots', () => {
  test('two class times, as the hidden field writes them', () => {
    assert.equal(
      detailsOfShownSlots([
        { days: '4', time: '08:00 ص - 09:40 ص', room: '1076' },
        { days: '2', time: '10:00 ص - 10:50 ص', room: '2012' },
      ]),
      '4 @t 08:00 ص - 09:40 ص @r 1076 @n 2 @t 10:00 ص - 10:50 ص @r 2012',
    );
  });

  test('several days on one time, a time across noon, spaces and line breaks', () => {
    assert.equal(
      detailsOfShownSlots([{ days: ' 3\n 5 ', time: '11:00  ص -\n 12:15 م', room: ' 5132 كلية اللغات ' }]),
      '3 5 @t 11:00 ص - 12:15 م @r 5132 كلية اللغات',
    );
  });

  test('no room: no @r', () => {
    assert.equal(detailsOfShownSlots([{ days: '1', time: '01:00 م - 02:40 م' }]), '1 @t 01:00 م - 02:40 م');
  });

  test('leaves out a slot without days or a time; none gives nothing', () => {
    assert.equal(
      detailsOfShownSlots([
        { days: '', time: '08:00 ص - 09:40 ص', room: '1' },
        { days: '2', time: '', room: '2' },
        { days: '3', time: 'لم يحدد', room: '3' },
        { days: '5', time: '08:00 ص - 08:50 ص', room: '4' },
      ]),
      '5 @t 08:00 ص - 08:50 ص @r 4',
    );
    assert.equal(detailsOfShownSlots([]), '');
  });
});
