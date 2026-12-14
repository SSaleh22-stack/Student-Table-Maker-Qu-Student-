/**
 * Rewrites system links before Expo Router handles them (NB-31, NB-73).
 *
 * - file:// (iOS "Open in", Android file VIEW) and content:// (Android VIEW from WhatsApp, Files,
 *   Gmail, …): the file is stashed (metadata only) and the app opens /notebook/receive.
 * - '<scheme>://expo-sharing' (Android share sheet, expo-sharing): the resolved payloads are read
 *   (expo-sharing copies each shared file into its cache) and stashed with sharedPayload true.
 *   clearSharedPayloads is NOT called here: the receive screen calls finishIncoming() only after
 *   the file is copied into a staging job, or when the student cancels.
 * - A saved copy of the offered courses page goes to the course import (iOS), or, on Android, where
 *   the import from Chrome was removed, to the import screen with its other ways in.
 * - Every other path (the app's own links, the dev client) is returned unchanged.
 *
 * Never throws (a throw here can crash the app): any failure falls back to the path as it came.
 */
import { File, FileMode } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { isSavedPageFile, looksLikeSavedPage, utf8Decode } from '@/lib/portal/savedPage';
import { importPageHref, setIncomingPage } from '@/lib/portal/sharedImport';
import type { IncomingFile } from '@/notebook/contracts/importing';
import { nameFromUri, setIncoming } from '@/notebook/import/incoming';

const RECEIVE = '/notebook/receive';
const IMPORT = '/import';

/** The first bytes of a file, as text ('' when it cannot be read). */
async function headOf(uri: string): Promise<string> {
  let handle: ReturnType<File['open']> | null = null;
  try {
    handle = new File(uri).open(FileMode.ReadOnly);
    return utf8Decode(await handle.readBytes(1024));
  } catch {
    return '';
  } finally {
    try {
      handle?.close();
    } catch {
      // Nothing to release.
    }
  }
}

/**
 * True for a saved web page: by its name or MIME type, else (a nameless content:// file, or one
 * Android calls application/octet-stream) by its first bytes. PDFs and notebooks never match.
 */
async function isSavedPage(uri: string, name?: string, mimeType?: string): Promise<boolean> {
  if (isSavedPageFile(name, mimeType)) return true;
  if (name && /\.(pdf|qunote|zip|png|jpe?g|heic|webp|gif)$/i.test(name)) return false;
  if (mimeType && !/^application\/octet-stream$/i.test(mimeType)) return false;
  return looksLikeSavedPage(await headOf(uri));
}

function isShareLink(path: string): boolean {
  // '<scheme>://expo-sharing' (optionally with a path or query).
  return /^[a-z][a-z0-9+.-]*:\/\/expo-sharing(?:[/?#]|$)/i.test(path);
}

function fileMeta(uri: string): { name: string; size?: number } {
  let name = '';
  let size: number | undefined;
  try {
    const f = new File(uri);
    name = f.name || '';
    const s = f.size;
    if (typeof s === 'number' && Number.isFinite(s) && s >= 0) size = s;
  } catch {
    // A content:// provider may not answer: the receive screen reads the size after the copy.
  }
  if (!name || /^\d+$/.test(name)) name = nameFromUri(uri) || name;
  return size === undefined ? { name } : { name, size };
}

const FILE_SHARES = new Set(['file', 'image', 'video', 'audio']);

async function sharedFiles(): Promise<IncomingFile[]> {
  // Text and links are not ours: skip resolving them (a shared URL is fetched over the network to
  // resolve it, which would hold the app's launch on a slow connection).
  try {
    if (!Sharing.getSharedPayloads().some((p) => FILE_SHARES.has(p.shareType))) return [];
  } catch {
    // Resolve below.
  }
  const payloads = await Sharing.getResolvedSharedPayloadsAsync();
  const out: IncomingFile[] = [];
  for (const p of payloads) {
    if (!p.contentUri || p.contentType == null || p.shareType === 'text' || p.shareType === 'url') continue;
    // A shared .html file resolves as 'website' too, but expo-sharing copied it into its cache
    // (a file: URI, written "file:/data/…" with one slash). Only a real link share is skipped.
    if ((p.contentType === 'text' || p.contentType === 'website') && !/^file:/i.test(p.contentUri)) continue;
    const file: IncomingFile = {
      uri: p.contentUri,
      name: p.originalName || nameFromUri(p.contentUri),
      via: 'share',
      sharedPayload: true,
    };
    const mime = p.contentMimeType || p.mimeType;
    if (mime) file.mimeType = mime;
    if (typeof p.contentSize === 'number' && p.contentSize >= 0) file.size = p.contentSize;
    out.push(file);
  }
  return out;
}

export async function redirectSystemPath({ path }: { path: string; initial: boolean }): Promise<string | null> {
  try {
    if (Platform.OS === 'web' || typeof path !== 'string') return path;
    if (isShareLink(path)) {
      const files = await sharedFiles();
      if (!files.length) return '/';
      if (files.length === 1 && (await isSavedPage(files[0].uri, files[0].name, files[0].mimeType))) {
        if (Platform.OS === 'android') {
          // No import from Chrome since Dec 14 2026 (its saved page lacks the instructor and the exam
          // period). An install that still takes saved pages (built before then) opens the ways in.
          Sharing.clearSharedPayloads();
          return IMPORT;
        }
        // A saved copy of the offered courses page goes to the course import.
        return importPageHref(setIncomingPage({ uri: files[0].uri, name: files[0].name, sharedPayload: true }));
      }
      setIncoming(files);
      return RECEIVE;
    }
    if (path.startsWith('file://') || path.startsWith('content://')) {
      const meta = fileMeta(path);
      if (await isSavedPage(path, meta.name)) {
        // Android: no import from Chrome (above).
        if (Platform.OS === 'android') return IMPORT;
        return importPageHref(setIncomingPage({ uri: path, name: meta.name, sharedPayload: false }));
      }
      setIncoming([
        {
          uri: path,
          name: meta.name,
          ...(meta.size !== undefined ? { size: meta.size } : {}),
          via: Platform.OS === 'ios' ? 'open-in' : 'view',
          sharedPayload: false,
        },
      ]);
      return RECEIVE;
    }
    return path;
  } catch {
    // A share link is not a route: land on the home screen rather than the unmatched-route screen.
    return typeof path === 'string' && isShareLink(path) ? '/' : path;
  }
}
