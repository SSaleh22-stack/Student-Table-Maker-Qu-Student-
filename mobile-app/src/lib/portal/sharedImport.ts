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

/**
 * The hand-off Safari left in the App Group, if it is fresh and readable. A stale or unreadable
 * one is forgotten here, so nothing ever opens for it.
 */
function readPending(): { courses: unknown } | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.get(PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const payload = JSON.parse(raw) as { at?: unknown; courses?: unknown };
    const at = typeof payload.at === 'number' ? payload.at : 0;
    if (at && Date.now() - at <= MAX_AGE_MS && Array.isArray(payload.courses) && payload.courses.length > 0) {
      return { courses: payload.courses };
    }
  } catch {
    // Unreadable: forgotten below.
  }
  try {
    storage.remove(PENDING_KEY);
  } catch {
    // Nothing more to do.
  }
  return null;
}

/** True when Safari left fresh courses for the app (does not take them). */
export function hasSafariImport(): boolean {
  return readPending() !== null;
}

/**
 * The sections Safari left for the app, and forgets them. Null when there are none (or they are
 * older than MAX_AGE_MS, or unreadable).
 */
export function takeSafariImport(): Course[] | null {
  const pending = readPending();
  if (!pending) return null;
  try {
    storage?.remove(PENDING_KEY);
  } catch {
    // Taken anyway: the screen imports it now.
  }
  return coursesFrom(pending.courses);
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

let incomingPage: { id: string; page: IncomingPage } | null = null;
let lastId = 0;

/**
 * Stores the page for /import-shared and returns its id, which goes in the route
 * (/import-shared?page=<id>). Only the screen opened for that id takes it: never another
 * /import-shared still mounted underneath (for example below a notebook screen).
 */
export function setIncomingPage(page: IncomingPage): string {
  lastId++;
  const id = String(lastId);
  incomingPage = { id, page: { ...page } };
  return id;
}

/** The route of the screen that reads the page with this id. */
export const importPageHref = (id: string) => `/import-shared?page=${id}` as const;

/** The saved page stored under this id, and forgets it. Null for any other id. */
export function takeIncomingPage(id: string | undefined): IncomingPage | null {
  if (!id || incomingPage?.id !== id) return null;
  const { page } = incomingPage;
  incomingPage = null;
  return page;
}
