import { requireOptionalNativeModule } from 'expo';
import { Platform, Share } from 'react-native';

/** A control's frame in window coordinates (measureInWindow): where the iPad share popover points. */
export type ShareAnchor = { x: number; y: number; width: number; height: number };

type TextShareModule = {
  /** iOS only. The anchor is optional (builds made before it was added take only the message). */
  shareAsync?(message: string, anchor?: ShareAnchor): Promise<boolean>;
  /** iOS: (paths). Android: (paths, mimeType, title). Missing in builds made before it was added. */
  shareFilesAsync?(paths: string[], mimeType?: string | null, title?: string | null): Promise<boolean>;
  /**
   * Android only: opens the file in the app that views its type (ACTION_VIEW). Rejects with
   * ERR_TEXT_SHARE_NO_APP when no app does. Missing in builds made before it was added.
   */
  openFileAsync?(path: string, mimeType: string | null): Promise<boolean>;
  /**
   * Android only: copies an image into the gallery (Pictures/QU Student) and resolves with its
   * content:// URI. Missing in builds made before it was added.
   */
  saveImageAsync?(path: string, displayName: string): Promise<string>;
};

// Missing in Expo Go and in builds made before this module was added: React Native's sheet is used then.
const native = Platform.OS === 'web' ? null : requireOptionalNativeModule<TextShareModule>('TextShare');

/**
 * Opens the share sheet with `message`. On iOS this goes through our own module, so the sheet
 * is anchored on regular-width iPhones (iPhone Duo's inner display), where React Native's
 * `Share.share` crashes. Elsewhere it is React Native's `Share.share`.
 */
export async function shareText(message: string, anchor?: ShareAnchor): Promise<void> {
  if (Platform.OS === 'ios' && native?.shareAsync) {
    // On iPad the sheet points at the tapped row, like the file shares do.
    await (anchor ? native.shareAsync(message, anchor) : native.shareAsync(message));
    return;
  }
  await Share.share({ message });
}

/** Whether several files can go in one share sheet (this build has the native function). */
export function canShareFilesTogether(): boolean {
  return typeof native?.shareFilesAsync === 'function';
}

/**
 * Shares several files (file:// URIs in the app's cache or files folder) in one share sheet.
 * Resolves when the sheet closes on iOS, once it is open on Android. Throws when this build has
 * no such function (check canShareFilesTogether first).
 */
export async function shareFilesTogether(uris: string[], o: { mimeType?: string; title?: string } = {}): Promise<void> {
  if (!native?.shareFilesAsync) throw new Error('sharing-unavailable');
  if (Platform.OS === 'ios') await native.shareFilesAsync(uris);
  else await native.shareFilesAsync(uris, o.mimeType ?? null, o.title ?? null);
}

// JS reaches installed builds by update, native code only with a new store build: both checks
// below are false on builds made before these functions were added, and the caller keeps the
// share sheet there.

/** Whether files can be opened straight in the app that views them (Android, with the native function). */
export function canOpenFiles(): boolean {
  return Platform.OS === 'android' && typeof native?.openFileAsync === 'function';
}

/**
 * Opens a file (a file:// URI in the app's cache or files folder) in the app that views `mimeType`,
 * e.g. an .ics in Samsung Calendar. Throws when no app opens it (code ERR_TEXT_SHARE_NO_APP) or
 * when this build has no such function (check canOpenFiles first).
 */
export async function openFile(uri: string, mimeType: string): Promise<void> {
  if (Platform.OS !== 'android' || !native?.openFileAsync) throw new Error('open-unavailable');
  await native.openFileAsync(uri, mimeType);
}

/** Whether images can be saved to the gallery (Android, with the native function). */
export function canSaveToGallery(): boolean {
  return Platform.OS === 'android' && typeof native?.saveImageAsync === 'function';
}

/**
 * Copies an image (a file:// URI in the app's cache or files folder) into the gallery's
 * "QU Student" album as `displayName`. Throws when this build has no such function (check
 * canSaveToGallery first) or the gallery refuses it.
 */
export async function saveToGallery(uri: string, displayName: string): Promise<void> {
  if (Platform.OS !== 'android' || !native?.saveImageAsync) throw new Error('save-unavailable');
  await native.saveImageAsync(uri, displayName);
}
