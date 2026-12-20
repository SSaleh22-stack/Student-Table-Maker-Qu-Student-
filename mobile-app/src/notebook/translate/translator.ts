/**
 * Translation for the notebook, on the device (modules/qu-translate): Apple's Translation framework on
 * iOS 18 and newer, Google ML Kit on Android. Nothing leaves the device; the first use of a language
 * pair downloads it once (iOS shows its own sheet, Android downloads in the background), then it works
 * offline.
 *
 * - translationAvailable(): the release switch is on AND this build has the module (it is missing in
 *   Expo Go and in builds made before it was added) AND the system can translate (iOS 18+).
 * - translateText(text, dir): long text goes line by line (core/translate/text.ts), so the original's
 *   line breaks survive and no call is too long. Failures become a TranslateError with a message for
 *   the student.
 */
import { QuTranslateNative } from '../../../modules/qu-translate';

import { tr } from '@/lib/i18n';
import { joinTranslation, splitForTranslation, type TranslateDirection } from '@/notebook/core/translate/text';
import { translateFlagOn } from '@/notebook/flags';

export type TranslateErrorKind = 'unavailable' | 'download' | 'cancelled' | 'failed';

export class TranslateError extends Error {
  readonly kind: TranslateErrorKind;
  constructor(kind: TranslateErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Whether the system can translate here (module present, iOS 18+). */
function nativeSupported(): boolean {
  try {
    return !!QuTranslateNative && QuTranslateNative.isSupported();
  } catch {
    return false;
  }
}

/** Whether translation is offered in this build (switch on, module present, system able). */
export function translationAvailable(): boolean {
  return translateFlagOn() && nativeSupported();
}

/** 'ready': works offline now; 'download': the first use downloads the languages; 'unsupported'. */
export type LanguageState = 'ready' | 'download' | 'unsupported';

export async function languageState(dir: TranslateDirection): Promise<LanguageState> {
  if (!QuTranslateNative || !nativeSupported()) return 'unsupported';
  try {
    const s = await QuTranslateNative.status(dir.source, dir.target);
    return s === 'installed' ? 'ready' : s === 'supported' ? 'download' : 'unsupported';
  } catch {
    // Unknown: let the translation itself find out.
    return 'download';
  }
}

/** The student-facing text for an error kind. */
export function translateErrorText(kind: TranslateErrorKind): string {
  switch (kind) {
    case 'unavailable':
      return tr('الترجمة تحتاج إلى iOS 18 أو أحدث، أو تحديث التطبيق', 'Translation needs iOS 18 or newer, or an app update');
    case 'download':
      return tr(
        'تعذّر تنزيل اللغتين. اتصل بالإنترنت مرة واحدة ثم حاول مجدداً',
        'Could not download the languages. Connect to the internet once and try again',
      );
    case 'cancelled':
      return tr('أُلغيت الترجمة', 'Translation was cancelled');
    case 'failed':
      return tr(
        'تعذّرت الترجمة. تأكد من تنزيل العربية والإنجليزية، ثم حاول مجدداً',
        'Could not translate. Make sure Arabic and English are downloaded, then try again',
      );
  }
}

function toTranslateError(e: unknown): TranslateError {
  if (e instanceof TranslateError) return e;
  const code = e && typeof e === 'object' ? (e as { code?: unknown }).code : undefined;
  const kind: TranslateErrorKind =
    code === 'ERR_TRANSLATE_UNSUPPORTED'
      ? 'unavailable'
      : code === 'ERR_TRANSLATE_DOWNLOAD'
        ? 'download'
        : code === 'ERR_TRANSLATE_CANCELLED'
          ? 'cancelled'
          : 'failed';
  return new TranslateError(kind, translateErrorText(kind));
}

/**
 * Translates text (trimmed; '' for empty text). `signal.aborted` stops between pieces (a newer request
 * replaced this one): the result is then thrown away by the caller.
 */
export async function translateText(text: string, dir: TranslateDirection, signal?: { readonly aborted: boolean }): Promise<string> {
  const native = QuTranslateNative;
  if (!native || !nativeSupported()) throw new TranslateError('unavailable', translateErrorText('unavailable'));
  const lines = splitForTranslation(text);
  const out: string[][] = [];
  try {
    for (const pieces of lines) {
      const done: string[] = [];
      for (const piece of pieces) {
        if (signal?.aborted) return '';
        done.push((await native.translate(piece, dir.source, dir.target)).trim());
      }
      out.push(done);
    }
  } catch (e) {
    throw toTranslateError(e);
  }
  return joinTranslation(out).trim();
}
