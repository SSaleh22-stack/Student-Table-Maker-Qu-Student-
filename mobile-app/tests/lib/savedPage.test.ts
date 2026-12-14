import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import {
  decodeQuotedPrintable,
  htmlFromSavedPage,
  isSavedPageFile,
  looksLikeSavedPage,
  utf8Decode,
} from '../../src/lib/portal/savedPage.ts';

/** Quoted-printable the way Chrome writes it: every non-ASCII byte as =XX, lines folded at 76 with "=". */
function qp(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let out = '';
  let line = '';
  for (const b of bytes) {
    const piece = b === 0x3d || b > 0x7e || (b < 0x20 && b !== 0x0a) ? `=${b.toString(16).toUpperCase().padStart(2, '0')}` : String.fromCharCode(b);
    if (piece === '\n') {
      out += `${line}\r\n`;
      line = '';
      continue;
    }
    if (line.length + piece.length > 75) {
      out += `${line}=\r\n`;
      line = '';
    }
    line += piece;
  }
  return out + line;
}

const PAGE = `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"></head><body>
<table><tbody><tr class="ROW1"><td data-th="رمز المقرر">CS101</td><td>مقدمة في الحاسب</td></tr></tbody></table>
<input type="hidden" name="myForm:offeredCoursesTable:0:section" value=" 1 @t 08:00 ص - 09:40 ص @r 5132 كلية اللغات">
</body></html>`;

/** An .mhtml file as Chrome on Android saves it (headers, a folded Content-Type, the HTML part, an image part). */
function mhtml(html: string): string {
  const boundary = '----MultipartBoundary--abc123XYZ----';
  return [
    'From: <Saved by Blink>',
    'Snapshot-Content-Location: https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
    'Subject: =?utf-8?Q?=D8=A7=D9=84=D9=85=D9=82=D8=B1=D8=B1=D8=A7=D8=AA?=',
    'Date: Mon, 30 Nov 2026 10:00:00 +0300',
    'MIME-Version: 1.0',
    'Content-Type: multipart/related;',
    '\ttype="text/html";',
    `\tboundary="${boundary}"`,
    '',
    '',
    `--${boundary}`,
    'Content-Type: text/html',
    'Content-ID: <frame-1@mhtml.blink>',
    'Content-Transfer-Encoding: quoted-printable',
    'Content-Location: https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
    '',
    qp(html),
    '',
    `--${boundary}`,
    'Content-Type: image/png',
    'Content-Transfer-Encoding: base64',
    'Content-Location: https://stu-gate.qu.edu.sa/logo.png',
    '',
    'iVBORw0KGgo=',
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

describe('htmlFromSavedPage', () => {
  test('reads the HTML part of a Chrome .mhtml file, Arabic included', () => {
    assert.equal(htmlFromSavedPage(mhtml(PAGE))?.trimEnd(), PAGE.replace(/\n/g, '\r\n'));
  });

  test('takes a plain .html file as it is', () => {
    assert.equal(htmlFromSavedPage(`﻿  ${PAGE}`), PAGE);
  });

  test('reads a base64 HTML part', () => {
    const b64 = Buffer.from(PAGE, 'utf8').toString('base64');
    const file = ['MIME-Version: 1.0', 'Content-Type: multipart/related; boundary="B"', '', '--B', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64, '--B--'].join('\n');
    assert.equal(htmlFromSavedPage(file), PAGE);
  });

  test('reads a file saved with LF line endings only', () => {
    assert.equal(htmlFromSavedPage(mhtml(PAGE).replace(/\r\n/g, '\n'))?.trimEnd(), PAGE);
  });

  test('handles a boundary with characters that are special in regular expressions', () => {
    const b = '----=_Part_1.2+(x)*?[y]$^';
    const file = ['MIME-Version: 1.0', `Content-Type: multipart/related; type="text/html"; boundary="${b}"`, '', `--${b}`, 'Content-Type: text/html', 'Content-Transfer-Encoding: quoted-printable', '', '<html><body>=D8=A7</body></html>', `--${b}--`].join('\r\n');
    assert.equal(htmlFromSavedPage(file)?.trimEnd(), '<html><body>ا</body></html>');
  });

  test('rejects anything else', () => {
    assert.equal(htmlFromSavedPage('%PDF-1.7\n...'), null);
    assert.equal(htmlFromSavedPage('MIME-Version: 1.0\nContent-Type: text/plain\n\nhello'), null);
    assert.equal(htmlFromSavedPage(''), null);
  });
});

describe('decodeQuotedPrintable', () => {
  test('joins soft line breaks and decodes UTF-8 bytes', () => {
    assert.equal(decodeQuotedPrintable('=D9=85=D8=B1=D8=AD=\r\n=D8=A8=D8=A7 a=3Db'), 'مرحبا a=b');
  });
});

describe('utf8Decode', () => {
  test('matches TextDecoder, including 4-byte characters', () => {
    const text = 'QU 🎓 جامعة القصيم';
    assert.equal(utf8Decode(new TextEncoder().encode(text)), text);
  });
});

describe('recognising a saved page', () => {
  test('by name or MIME type', () => {
    assert.ok(isSavedPageFile('المقررات المطروحة.mhtml'));
    assert.ok(isSavedPageFile('page.HTM'));
    assert.ok(isSavedPageFile(undefined, 'multipart/related'));
    assert.ok(!isSavedPageFile('notes.pdf', 'application/pdf'));
    assert.ok(!isSavedPageFile('1000123', 'application/octet-stream'));
  });

  test('by its first bytes', () => {
    assert.ok(looksLikeSavedPage(mhtml(PAGE).slice(0, 1024)));
    assert.ok(looksLikeSavedPage('<!doctype html><html>'));
    assert.ok(!looksLikeSavedPage('%PDF-1.7'));
    assert.ok(!looksLikeSavedPage('PK\u0003\u0004'));
  });
});

/**
 * Android: the import from Chrome (save the page, then pick or share it) was removed on Dec 14 2026,
 * so the app no longer offers itself for saved pages. iOS still opens one (any file, «Open in»).
 */
describe('Android takes no saved pages', () => {
  const expo = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8')).expo;
  const SAVED_PAGE = ['multipart/related', 'application/x-mimearchive', 'text/html'];

  test('not in the open-with filters', () => {
    const mimes: string[] = expo.android.intentFilters.flatMap((f: { data: { mimeType?: string }[] }) => f.data.map((d) => d.mimeType));
    assert.ok(mimes.includes('application/pdf'));
    for (const m of SAVED_PAGE) assert.ok(!mimes.includes(m), m);
  });

  test('not in the share sheet', () => {
    const sharing = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-sharing')[1].android;
    assert.ok(sharing.singleShareMimeTypes.includes('application/pdf'));
    for (const m of SAVED_PAGE) assert.ok(!sharing.singleShareMimeTypes.includes(m), m);
  });
});
