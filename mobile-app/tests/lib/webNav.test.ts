import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { httpsUpgrade } from '../../src/lib/webNav.ts';

/** Same rule as the import frame: https pages of qu.edu.sa only. */
const allowQu = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'qu.edu.sa' || u.hostname.endsWith('.qu.edu.sa'));
  } catch {
    return false;
  }
};

describe('httpsUpgrade', () => {
  test('a university page reached over http loads over https', () => {
    const redirect = 'http://stu-gate.qu.edu.sa/qu/ui/home.faces;jsessionid=abc!1!2';
    assert.equal(httpsUpgrade(redirect, allowQu), 'https://stu-gate.qu.edu.sa/qu/ui/home.faces;jsessionid=abc!1!2');
  });

  test('the scheme is matched in any case', () => {
    assert.equal(httpsUpgrade('HTTP://myqu.qu.edu.sa/login', allowQu), 'https://myqu.qu.edu.sa/login');
  });

  test('an http page the frame would not allow over https stays blocked', () => {
    assert.equal(httpsUpgrade('http://example.com/', allowQu), null);
    assert.equal(httpsUpgrade('http://qu.edu.sa.example.com/', allowQu), null);
  });

  test('https and other schemes are left alone', () => {
    assert.equal(httpsUpgrade('https://stu-gate.qu.edu.sa/', allowQu), null);
    assert.equal(httpsUpgrade('nafath://open', allowQu), null);
    assert.equal(httpsUpgrade('javascript:alert(1)', allowQu), null);
  });
});
