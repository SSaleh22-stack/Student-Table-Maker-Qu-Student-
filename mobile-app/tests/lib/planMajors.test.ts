import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { GuestError } from '../../src/lib/portal/guest.ts';
import { copyMajors, joinCampuses, readCampuses, taughtDegrees } from '../../src/lib/portal/planMajors.ts';

// The portals number the colleges again for each campus: «العلوم» is 7 at the first and 1 at the second.
const men = {
  colleges: [{ id: '7', name: 'العلوم' }, { id: '4', name: 'الهندسة' }],
  majors: [
    { index: '0', name: 'الكيمياء', collegeId: '7' },
    { index: '1', name: 'هندسة مدنية', collegeId: '4' },
  ],
};
const women = {
  colleges: [{ id: '1', name: 'العلـوم' }, { id: '4', name: 'التربية' }],
  majors: [
    { index: '0', name: 'الكيمياء', collegeId: '1' },
    { index: '1', name: 'رياض الأطفال', collegeId: '4', label: 'رياض أطفال' },
  ],
};
const unayzah = { colleges: [{ id: '2', name: 'الهندسة - عنيزة' }], majors: [{ index: '0', name: 'هندسة مدنية', collegeId: '2' }] };
const campuses = ['1', '2', '17'].map((value) => ({ value, label: `مقر ${value}` }));

describe('majors of every campus', () => {
  const joined = joinCampuses([{ campus: '1', ...men }, { campus: '2', ...women }, { campus: '17', ...unayzah }]);
  const major = (name: string) => joined.majors.filter((m) => m.name === name);

  test('a major at two campuses is shown once and read from the first', () => {
    assert.equal(major('الكيمياء').length, 1);
    assert.equal(major('الكيمياء')[0].campus, '1');
    assert.equal(major('الكيمياء')[0].portalCollegeId, '7');
    assert.deepEqual(joined.colleges.map((c) => c.name), ['العلوم', 'الهندسة', 'التربية', 'الهندسة - عنيزة']);
  });

  test('a major only at another campus is there, with that campus and its college number', () => {
    const [m] = major('رياض الأطفال');
    assert.equal(m.campus, '2');
    assert.equal(m.portalCollegeId, '4');
    assert.equal(m.label, 'رياض أطفال');
    // Not under «الهندسة», which has the same number at the first campus.
    assert.equal(joined.colleges.find((c) => c.id === m.collegeId)?.name, 'التربية');
  });

  test('the same major in another college stays, as its plan may differ', () => {
    assert.deepEqual(major('هندسة مدنية').map((m) => m.campus), ['1', '17']);
  });

  test('every row has its own key', () => {
    assert.equal(new Set(joined.majors.map((m) => `${m.collegeId}-${m.index}`)).size, joined.majors.length);
  });

  test('reads all campuses, a few at a time, and keeps their order', async () => {
    const all = Array.from({ length: 11 }, (_, i) => String(i));
    let open = 0;
    let most = 0;
    const read = async (campus: string) => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, campus === '0' ? 20 : 1));
      open--;
      return { colleges: [{ id: '1', name: 'العلوم' }], majors: [{ index: '0', name: 'الكيمياء', collegeId: '1' }, { index: '1', name: `تخصص ${campus}`, collegeId: '1' }] };
    };
    const { majors } = await readCampuses(all, read);
    assert.equal(majors.length, 12);
    assert.equal(majors[0].campus, '0');
    assert.ok(most <= 4, `${most} at once`);
  });

  test('a campus that can’t be read fails the read, so no major goes missing quietly', async () => {
    const read = async (campus: string) => {
      if (campus === '2') throw new GuestError('network');
      return men;
    };
    await assert.rejects(readCampuses(['1', '2'], read), (e: GuestError) => e.kind === 'network');
  });
});

describe('the server copy', () => {
  const copy = { campuses, degrees: [{ value: '10', label: 'دبلوم' }, { value: '1', label: 'بكالوريوس' }], majors: { '1|1': men, '2|1': women } };

  test('a degree’s majors at every campus', () => {
    assert.deepEqual(copyMajors(copy, '1')?.majors.map((m) => m.name), ['الكيمياء', 'هندسة مدنية', 'رياض الأطفال']);
    assert.equal(copyMajors(copy, '10'), null);
  });

  test('degrees without majors anywhere are left out', () => {
    assert.deepEqual(taughtDegrees(copy).map((d) => d.value), ['1']);
    // A copy without any majors says nothing about the degrees.
    assert.equal(taughtDegrees({ ...copy, majors: {} }).length, 2);
  });
});
