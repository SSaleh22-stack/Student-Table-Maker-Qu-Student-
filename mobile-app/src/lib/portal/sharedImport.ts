/**
 * Courses that reach the app without the student signing in inside it:
 *
 * - iPhone / iPad: the Safari extension (targets/safari) and the share-sheet action
 *   (targets/share-import) read the offered courses page in Safari, where the student signed in
 *   themselves, and leave the sections in the App Group. Then they open qustudent://import-shared.
 * - Android: a copy of the page saved in Chrome (.mhtml), shared to the app, opened with it, or
 *   picked on the import screen. +native-intent.tsx (or the picker) stashes the file here and
 *   opens /import-shared.
 *
 * Whatever arrives is untrusted: it goes through parsePortalMessage, like the in-app import.
 */
import { ExtensionStorage } from '@bacons/apple-targets';
import { Platform } from 'react-native';

import type { Course } from '@/lib/types';

import { parsePortalMessage } from './portal';

/** Shared with the extensions (targets/safari, targets/share-import): keep in step. */
const APP_GROUP = 'group.net.qustudent.app';
const PENDING_KEY = 'pendingCourseImport';

/** Older hand-offs are ignored (the student moved on; a stale import would only surprise). */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

const storage = Platform.OS === 'ios' ? new ExtensionStorage(APP_GROUP) : null;

/** Validated sections from a raw list (anything the extensions or the page sent). */
export function coursesFrom(raw: unknown): Course[] {
  const msg = parsePortalMessage(JSON.stringify({ type: 'courses', courses: Array.isArray(raw) ? raw : [] }));
  return msg?.type === 'courses' ? msg.courses : [];
}

/** True when Safari left courses for the app (does not take them). */
export function hasSafariImport(): boolean {
  try {
    return !!storage?.get(PENDING_KEY);
  } catch {
    return false;
  }
}

/**
 * The sections Safari left for the app, and forgets them. Null when there are none (or they are
 * older than MAX_AGE_MS, or unreadable).
 */
export function takeSafariImport(): Course[] | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.get(PENDING_KEY);
    storage.remove(PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const payload = JSON.parse(raw) as { at?: unknown; courses?: unknown };
    const at = typeof payload.at === 'number' ? payload.at : 0;
    if (!at || Date.now() - at > MAX_AGE_MS) return null;
    return coursesFrom(payload.courses);
  } catch {
    return null;
  }
}

/** A saved page handed to the app (Android): where it is and how it came. */
export interface IncomingPage {
  uri: string;
  name?: string;
  /** Came through the share sheet: expo-sharing's cached copy is cleared once it is read. */
  sharedPayload: boolean;
  /** A copy the app made (document picker): deleted once it is read. */
  ownCopy?: boolean;
}

let incomingPage: IncomingPage | null = null;

export function setIncomingPage(page: IncomingPage): void {
  incomingPage = { ...page };
}

/** The saved page waiting for /import-shared, and forgets it. */
export function takeIncomingPage(): IncomingPage | null {
  const page = incomingPage;
  incomingPage = null;
  return page;
}
