/**
 * What the Blackboard sync keeps on the phone, and a small live store the screens read.
 *
 * - The calendar link is a private address (anyone with it can read the student's Blackboard
 *   calendar), so it lives in the keychain / keystore, readable after the first unlock so the
 *   background check can use it.
 * - The last check of each source (when, how it went, how many items) and the items found so far
 *   are in AsyncStorage. Mail items are kept between checks (each check only reads new emails);
 *   calendar items are replaced by every successful check (the feed is always complete).
 * - `announced`: tasks the background check already notified about (and scheduled reminders
 *   for) before the app added them, so they are announced once and stray reminders can be removed.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import type { FoundItem } from './merge.ts';

const ICS_KEY = 'qu-student.blackboard.ics';
const STATUS_KEY = 'qu-student:blackboard:status:v1';
const FOUND_KEY = 'qu-student:blackboard:found:v1';
const ANNOUNCED_KEY = 'qu-student:blackboard:announced:v1';
const STORE_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

/** Why a source could not be read. */
export type SyncError =
  | 'offline'
  /** The link does not give a calendar (wrong address, or a login page). */
  | 'not-calendar'
  /** Blackboard refused the link (made again, so the old one stopped working). */
  | 'expired'
  | 'signed-out'
  /** The university does not let the app read mail. */
  | 'denied'
  | 'server';

export interface SourceStatus {
  /** ISO, when it was last checked. */
  at: string;
  ok: boolean;
  error?: SyncError;
  /** Items found in this source (upcoming and recent). */
  count: number;
}

export interface SavedStatus {
  calendar?: SourceStatus;
  mail?: SourceStatus;
  /** ISO: emails received after this were not read yet. */
  mailSince?: string;
}

export interface SavedFound {
  calendar: FoundItem[];
  mail: FoundItem[];
}

const readJson = async <T>(key: string): Promise<T | null> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});

// ── Calendar link ────────────────────────────────────────────────────────────

/**
 * The link as Blackboard's "share calendar" gives it, made into an https address: webcal:// is the
 * same address over https. Null for anything that is not a web address.
 */
export const cleanCalendarLink = (input: string): string | null => {
  let v = input.trim();
  if (!v) return null;
  v = v.replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.hostname.includes('.')) return null;
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return null;
  }
};

/** Blackboard's own address (the university's, or Blackboard's cloud). Other sites are refused. */
export const isBlackboardHost = (link: string): boolean => {
  try {
    const host = new URL(link).hostname.toLowerCase();
    return [/(^|\.)qu\.edu\.sa$/, /(^|\.)blackboard\.com$/, /(^|\.)bbcollab\.com$/].some((re) => re.test(host));
  } catch {
    return false;
  }
};

export async function getCalendarLink(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ICS_KEY, STORE_OPTIONS);
  } catch {
    return null;
  }
}

export async function setCalendarLink(link: string | null): Promise<void> {
  if (link) await SecureStore.setItemAsync(ICS_KEY, link, STORE_OPTIONS);
  else {
    await SecureStore.deleteItemAsync(ICS_KEY, STORE_OPTIONS).catch(() => {});
    const found = await readFound();
    await writeFound({ ...found, calendar: [] });
    await patchStatus({ calendar: undefined });
  }
}

// ── Status and found items ───────────────────────────────────────────────────

export const readStatus = async (): Promise<SavedStatus> => (await readJson<SavedStatus>(STATUS_KEY)) ?? {};

export async function patchStatus(patch: Partial<SavedStatus>): Promise<SavedStatus> {
  const next = { ...(await readStatus()), ...patch };
  await writeJson(STATUS_KEY, next);
  live.set({ status: next });
  return next;
}

export async function readFound(): Promise<SavedFound> {
  const v = await readJson<Partial<SavedFound>>(FOUND_KEY);
  return {
    calendar: Array.isArray(v?.calendar) ? v.calendar : [],
    mail: Array.isArray(v?.mail) ? v.mail : [],
  };
}

export const writeFound = (found: SavedFound) => writeJson(FOUND_KEY, found);

export const readAnnounced = async (): Promise<string[]> => {
  const v = await readJson<unknown>(ANNOUNCED_KEY);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};

export const writeAnnounced = (ids: readonly string[]) => writeJson(ANNOUNCED_KEY, [...new Set(ids)].slice(-500));

/** Forgets the items found in emails and where mail reading stopped (the tasks they made stay). */
export async function forgetMail(): Promise<void> {
  const found = await readFound();
  await writeFound({ ...found, mail: [] });
  await patchStatus({ mail: undefined, mailSince: undefined });
}

// ── Live store for the screens ──────────────────────────────────────────────

export interface LiveState {
  status: SavedStatus;
  /** A check is running now. */
  running: boolean;
  /** Tasks added by the last check, for the "added from Blackboard" message. Cleared once shown. */
  justAdded: { titles: string[]; at: number } | null;
}

let state: LiveState = { status: {}, running: false, justAdded: null };
const listeners = new Set<() => void>();

export const live = {
  get: () => state,
  set(patch: Partial<LiveState>) {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};

export const useBlackboardLive = (): LiveState => useSyncExternalStore(live.subscribe, live.get, live.get);

/** Asks the app-wide sync (components/BlackboardSync.tsx) to check now. */
const syncRequests = new Set<() => void>();
export const onSyncRequest = (fn: () => void) => {
  syncRequests.add(fn);
  return () => {
    syncRequests.delete(fn);
  };
};
export const requestSync = () => syncRequests.forEach((fn) => fn());
