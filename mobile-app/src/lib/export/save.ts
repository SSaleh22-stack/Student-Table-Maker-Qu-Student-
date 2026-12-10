/**
 * Phones: write export files to the app's cache folder and open the share sheet
 * (save to Files, AirDrop, WhatsApp, email, open in Calendar/Excel…). On Android the calendar file
 * opens in the calendar app instead and the image can go straight to the gallery: its share sheet
 * offers neither (see modules/text-share).
 *
 * Every shared file is written by us into `Paths.cache`. Files made by other modules (the PDF
 * printer, the screenshot) live in folders this app may not share from — Expo Go on Android
 * refuses them — so we take their bytes as base64 and write our own copy.
 */
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { canOpenFiles, canSaveToGallery, openFile, saveToGallery } from '../../../modules/text-share';

import { ymd } from './dates';
import { PAGE } from './html';

export interface ExportFile {
  /** File name with extension, e.g. "qu-schedule.ics" */
  name: string;
  mimeType: string;
  /** iOS type identifier, so the share sheet offers the right apps */
  uti?: string;
  data: string | Uint8Array;
}

/** Where on screen the next share sheet comes from (window points): the button that was tapped. */
export interface ShareAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

let anchor: ShareAnchor | undefined;

/**
 * Sets the button the next share sheet points at. On an iPad the sheet is a popover; without an
 * anchor it pointed at the bottom middle of the screen instead of the tapped row.
 */
/** The row set by setShareAnchor (for the text share, which doesn't go through expo-sharing). */
export const getShareAnchor = (): ShareAnchor | undefined => anchor;

export const setShareAnchor = (a: ShareAnchor | undefined) => {
  anchor = a;
};

const share = async (uri: string, mimeType: string, uti: string | undefined, title: string) => {
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing unavailable');
  await Sharing.shareAsync(uri, { mimeType, UTI: uti, dialogTitle: title, anchor });
};

/** Writes base64 bytes to our cache folder under `name`. */
const writeBase64 = async (base64: string, name: string): Promise<File> => {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  await file.write(base64, { encoding: 'base64' });
  return file;
};

/** Writes base64 bytes to our cache folder under `name` and shares that file. */
const shareBase64 = async (base64: string, name: string, mimeType: string, uti: string) => {
  const file = await writeBase64(base64, name);
  await share(file.uri, mimeType, uti, name);
};

const writeFile = async ({ name, data }: ExportFile): Promise<File> => {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  await file.write(data);
  return file;
};

export async function shareFile(file: ExportFile): Promise<void> {
  const written = await writeFile(file);
  await share(written.uri, file.mimeType, file.uti, file.name);
}

/**
 * Android: opens the file in the app that views its type (the calendar file in Samsung Calendar:
 * the share sheet offers no calendar app). The share sheet is still used on iOS, on builds without
 * the native function, and when no app opens the file (e.g. a phone with only Google Calendar,
 * which imports no files).
 */
export async function openOrShareFile(file: ExportFile): Promise<void> {
  const written = await writeFile(file);
  if (canOpenFiles()) {
    try {
      await openFile(written.uri, file.mimeType);
      return;
    } catch {
      // No app opens it: the share sheet can still save it (Drive, Files…).
    }
  }
  await share(written.uri, file.mimeType, file.uti, file.name);
}

let fontCss: Promise<string> | null = null;

/**
 * The app's own Arabic font as @font-face rules with the font files inside them. The page used to
 * load it from Google Fonts; when that was not ready (or offline) the PDF fell back to a system
 * font. Read once per app run.
 */
const embeddedFontCss = (): Promise<string> =>
  (fontCss ??= (async () => {
    const faces = await Promise.all(
      (
        [
          [IBMPlexSansArabic_400Regular, 400],
          [IBMPlexSansArabic_600SemiBold, 600],
          [IBMPlexSansArabic_700Bold, 700],
        ] as const
      ).map(async ([module, weight]) => {
        const asset = Asset.fromModule(module);
        await asset.downloadAsync();
        const data = await new File(asset.localUri ?? asset.uri).base64();
        return `@font-face{font-family:'IBM Plex Sans Arabic';font-weight:${weight};src:url(data:font/ttf;base64,${data}) format('truetype');}`;
      }),
    );
    return faces.join('');
  })().catch(() => {
    fontCss = null;
    return '';
  }));

/** The export page with the app's font inside it, and no Google Fonts request. */
const withAppFont = async (html: string): Promise<string> => {
  const css = await embeddedFontCss();
  if (!css) return html;
  return html.replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, '').replace('<style>', `<style>${css}`);
};

export async function sharePdf(html: string, name: string): Promise<void> {
  const { base64 } = await Print.printToFileAsync({ html: await withAppFont(html), width: PAGE.width, height: PAGE.height, base64: true });
  if (!base64) throw new Error('empty pdf');
  await shareBase64(base64, name, 'application/pdf', 'com.adobe.pdf');
}

/**
 * The system print window (it also offers "Save as PDF"). Closing the window without printing is
 * not a failure: iOS rejects with ERR_PRINT_INCOMPLETE then, and that is let through quietly.
 */
export async function printHtml(html: string): Promise<void> {
  try {
    await Print.printAsync({
      html: await withAppFont(html),
      width: PAGE.width,
      height: PAGE.height,
      // Android's print window starts in portrait otherwise, and the landscape pages filled only the
      // top half of each sheet. iOS already prints the landscape pages whole, so it is left as it was.
      ...(Platform.OS === 'android' ? { orientation: Print.Orientation.landscape } : {}),
    });
  } catch (e) {
    if (isPrintCancelled(e)) return;
    throw e;
  }
}

/** expo-print's "Printing did not complete" (the student closed the print window). */
const isPrintCancelled = (e: unknown): boolean =>
  !!e && typeof e === 'object' && 'code' in e && (e as { code?: unknown }).code === 'ERR_PRINT_INCOMPLETE';

/** `data` is the PNG as base64 (captureRef with result "base64"). */
export async function shareImage(data: string, name: string): Promise<void> {
  await shareBase64(data, name, 'image/png', 'public.png');
}

/**
 * Whether the image can be saved to the gallery from here (Android, on builds with the native
 * function). Android's share sheet has no "save to gallery"; iOS's has "Save Image".
 */
export const canSaveImage = (): boolean => canSaveToGallery();

/** "qu-schedule.png" → "qu-schedule-20261210-153045.png": each saved copy has its own name in the album. */
const withTime = (name: string, d = new Date()): string => {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join('');
  return `${base}-${ymd(d)}-${time}${ext}`;
};

/** Saves the PNG (base64, e.g. "qu-schedule.png") to the gallery's "QU Student" album. */
export async function saveImage(data: string, name: string): Promise<void> {
  // Its own name in the cache too: an app still reading an earlier shared "qu-schedule.png" keeps it.
  const saved = withTime(name);
  const file = await writeBase64(data, saved);
  try {
    await saveToGallery(file.uri, saved);
  } finally {
    // The gallery has its own copy now; ours was only for handing it over.
    try {
      file.delete();
    } catch {
      // Left for the system to clear with the rest of the cache.
    }
  }
}
