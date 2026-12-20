import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { PageItem, TextItem } from '../../../src/notebook/core/model/index.ts';
import {
  AR_TO_EN,
  EN_TO_AR,
  detectDirection,
  flipDirection,
  joinTranslation,
  normalizePdfText,
  splitForTranslation,
  textOfItems,
  freeTranslationTop,
  translationCandidates,
  translationColumn,
  translationTop,
  TRANSLATION_GAP,
  TRANSLATION_MARGIN,
} from '../../../src/notebook/core/translate/text.ts';

const text = (id: string, x: number, y: number, t: string, h = 24): TextItem => ({
  id,
  kind: 'text',
  box: { x, y, w: 200, h, rot: 0 },
  text: t,
  size: 18,
  color: '#1B2533',
  bold: false,
});

describe('detectDirection', () => {
  test('English text goes to Arabic, Arabic text to English', () => {
    assert.deepEqual(detectDirection('Computer networks'), EN_TO_AR);
    assert.deepEqual(detectDirection('الشبكات الحاسوبية'), AR_TO_EN);
  });

  test('mixed text follows the script with more letters', () => {
    assert.deepEqual(detectDirection('مقدمة في TCP/IP والشبكات'), AR_TO_EN);
    assert.deepEqual(detectDirection('The word شبكة means network'), EN_TO_AR);
  });

  test('no letters: the fallback', () => {
    assert.deepEqual(detectDirection('123 + 456'), EN_TO_AR);
    assert.deepEqual(detectDirection('٣٤٥', AR_TO_EN), AR_TO_EN);
  });

  test('flip swaps the pair', () => {
    assert.deepEqual(flipDirection(EN_TO_AR), AR_TO_EN);
    assert.deepEqual(flipDirection(AR_TO_EN), EN_TO_AR);
  });
});

describe('normalizePdfText', () => {
  test('joins the wrapped lines of one sentence', () => {
    const raw = 'A computer network is a set of computers sharing\nresources located on or provided by network\nnodes.';
    assert.equal(normalizePdfText(raw), 'A computer network is a set of computers sharing resources located on or provided by network nodes.');
  });

  test('keeps bullets, titles and sentence ends apart', () => {
    const raw = 'Introduction\n• Networks connect devices together over links\n• They share data\nA protocol is a set of rules.\nIt defines formats.';
    assert.equal(
      normalizePdfText(raw),
      'Introduction\n• Networks connect devices together over links\n• They share data\nA protocol is a set of rules.\nIt defines formats.',
    );
  });

  test('joins a word broken with a hyphen and tidies spaces', () => {
    assert.equal(normalizePdfText('The trans-\nmission  medium\u00A0is   copper and also some long words here'), 'The transmission medium is copper and also some long words here');
  });

  test('empty lines end paragraphs; windows line ends', () => {
    assert.equal(normalizePdfText('First paragraph of the slide text\r\n\r\nSecond one'), 'First paragraph of the slide text\nSecond one');
    assert.equal(normalizePdfText('  \n \n'), '');
  });
});

describe('splitForTranslation / joinTranslation', () => {
  test('one piece per line, empty lines kept as places', () => {
    const parts = splitForTranslation('one\n\ntwo');
    assert.deepEqual(parts, [['one'], [], ['two']]);
    assert.equal(joinTranslation([['واحد'], [], ['اثنان']]), 'واحد\n\nاثنان');
  });

  test('a long line is cut at sentence ends', () => {
    const s = 'This is a sentence. '.repeat(20).trim();
    const parts = splitForTranslation(s, 100);
    assert.equal(parts.length, 1);
    assert.ok(parts[0].length > 1);
    for (const p of parts[0]) {
      assert.ok(p.length <= 100, p);
      assert.ok(p.endsWith('.'), p);
    }
    assert.equal(parts[0].join(' '), s);
  });

  test('a long line without sentence ends is cut at spaces', () => {
    const s = 'word '.repeat(60).trim();
    const parts = splitForTranslation(s, 50)[0];
    for (const p of parts) assert.ok(p.length <= 50);
    assert.equal(parts.join(' '), s);
  });
});

describe('textOfItems', () => {
  test('text boxes top to bottom, then by reading side; others and empty ones left out', () => {
    const stroke: PageItem = { id: 's', kind: 'stroke', tool: 'pen', color: '#000000', width: 2, pressure: false, pts: [0, 0, 0.5] };
    const items: PageItem[] = [text('b', 10, 100, 'second'), stroke, text('a', 10, 10, 'first'), text('e', 10, 200, '   '), text('c', 300, 102, 'right')];
    assert.equal(textOfItems(items, false), 'first\nsecond\nright');
    assert.equal(textOfItems(items, true), 'first\nright\nsecond');
  });
});

describe('where the translation goes', () => {
  const page = { w: 600, h: 800 };

  test('as wide as the original, inside the margins', () => {
    assert.deepEqual(translationColumn({ x: 100, y: 0, w: 300, h: 50 }, page), { x: 100, w: 300 });
    assert.deepEqual(translationColumn({ x: 0, y: 0, w: 40, h: 50 }, page), { x: TRANSLATION_MARGIN, w: 180 });
    const wide = translationColumn({ x: 10, y: 0, w: 900, h: 50 }, page);
    assert.equal(wide.w, page.w - 2 * TRANSLATION_MARGIN);
    assert.equal(wide.x, TRANSLATION_MARGIN);
    const right = translationColumn({ x: 550, y: 0, w: 100, h: 50 }, page);
    assert.equal(right.x + right.w, page.w - TRANSLATION_MARGIN);
  });

  test('under the original, else above, else at the bottom of the page', () => {
    assert.equal(translationTop({ x: 0, y: 100, w: 100, h: 50 }, 60, page), 150 + TRANSLATION_GAP);
    assert.equal(translationTop({ x: 0, y: 600, w: 100, h: 150 }, 100, page), 600 - TRANSLATION_GAP - 100);
    assert.equal(translationTop({ x: 0, y: 20, w: 100, h: 760 }, 100, page), page.h - TRANSLATION_MARGIN - 100);
  });

  test('candidates go down from under the original, then up from above it', () => {
    const c = translationCandidates({ x: 0, y: 300, w: 100, h: 50 }, 60, page, 100);
    assert.deepEqual(c, [362, 462, 562, 662, 228, 128, 28]);
    assert.deepEqual(translationCandidates({ x: 0, y: 0, w: 10, h: 10 }, 900, page), []);
  });

  test('the first free band wins; none free: under the original', async () => {
    const area = { x: 0, y: 300, w: 100, h: 50 };
    // The slide's bullets fill 362..520: the first free top past them.
    const busy = (top: number) => top < 520;
    assert.equal(await freeTranslationTop(area, 60, page, busy, 100), 562);
    assert.equal(await freeTranslationTop(area, 60, page, async () => true, 100), translationTop(area, 60, page));
    assert.equal(await freeTranslationTop(area, 60, page, () => false), 300 + 50 + TRANSLATION_GAP);
  });
});
