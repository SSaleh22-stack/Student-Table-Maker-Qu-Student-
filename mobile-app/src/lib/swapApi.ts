/**
 * «تبديل الشعب» on the phone: talking to the QU Student server (section-watch-worker/src/swaps.js)
 * and what the phone remembers between visits (the campus last opened, for the add form; the WhatsApp
 * number; and the campuses it posted on, for «طلباتي»).
 *
 * The server knows the phone only by its random id (lib/serverWatch.ts getDeviceId), and sends match
 * notifications to its push token (store builds only; Expo Go has none, so it just shows matches).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { getLang } from '@/lib/i18n';
import { prepareSectionAlerts } from '@/lib/sectionAlerts';
import { getDeviceId, getPushToken, SECTION_WATCH_URL } from '@/lib/serverWatch';
import { placeKey, type SwapItem, type SwapPlace, type SwapPost } from '@/lib/swaps';

const PLACE_KEY = 'qu-student:swap-place';
const PREFS_KEY = 'qu-student:swap-prefs';
const POSTED_KEY = 'qu-student:swap-posted-places';
const TIMEOUT_MS = 20_000;

export type SwapFailure = 'network' | 'bad-request' | 'too-many' | 'gone' | 'busy' | 'server';

export class SwapError extends Error {
  constructor(readonly kind: SwapFailure) {
    super(kind);
  }
}

/** The major the add form reads the offered sections from (QU's public page, latest term). */
export interface SwapMajor {
  degree: string;
  collegeId: string;
  major: string;
  degreeLabel?: string;
  collegeName?: string;
  majorLabel?: string;
}

export interface SwapPrefs {
  whatsapp?: string;
}

/* ── Remembered on the phone ── */

const readJson = async <T>(key: string): Promise<T | null> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};
const writeJson = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});

export const loadPlace = (): Promise<SwapPlace | null> => readJson<SwapPlace>(PLACE_KEY);
export const savePlace = (p: SwapPlace) => writeJson(PLACE_KEY, p);

export const loadPrefs = async (): Promise<SwapPrefs> => (await readJson<SwapPrefs>(PREFS_KEY)) ?? {};
export async function savePrefs(patch: SwapPrefs): Promise<void> {
  const prev = await loadPrefs();
  await writeJson(PREFS_KEY, { ...prev, ...patch });
}

/** The campuses this phone posted on (for «طلباتي»), the current one first. */
export async function postedPlaces(): Promise<SwapPlace[]> {
  return (await readJson<SwapPlace[]>(POSTED_KEY)) ?? [];
}
async function rememberPosted(p: SwapPlace): Promise<void> {
  const list = (await postedPlaces()).filter((x) => placeKey(x) !== placeKey(p));
  await writeJson(POSTED_KEY, [p, ...list].slice(0, 6));
}

/* ── The server ── */

async function call<T extends object>(path: string, body: object): Promise<T> {
  let res: Response;
  try {
    const id = await getDeviceId();
    res = await fetch(`${SECTION_WATCH_URL}/v1/swaps/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${id}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SwapError('network');
  }
  const data = (await res.json().catch(() => null)) as ({ ok: boolean; error?: string } & T) | null;
  if (data?.ok) return data;
  const e = data?.error;
  throw new SwapError(e === 'bad-request' || e === 'too-many' || e === 'gone' || e === 'busy' ? e : 'server');
}

/** The push token, with the Android channel the notifications land in (none in Expo Go or on web). */
const pushToken = async (): Promise<string | null> => {
  await prepareSectionAlerts();
  return getPushToken();
};

const placeOf = (p: SwapPlace): SwapPlace => ({ university: p.university, campus: p.campus, campusLabel: p.campusLabel });

export async function fetchSwaps(place: SwapPlace): Promise<SwapItem[]> {
  const r = await call<{ items: SwapItem[] }>('list', { place: placeOf(place), pushToken: await pushToken() });
  return Array.isArray(r.items) ? r.items : [];
}

export async function addSwap(place: SwapPlace, post: SwapPost): Promise<SwapItem> {
  const r = await call<{ item: SwapItem }>('add', { place: placeOf(place), post, pushToken: await pushToken(), lang: getLang() });
  await rememberPosted(place);
  return r.item;
}

export const markSwapDone = (place: SwapPlace, id: string) => call('done', { place: placeOf(place), id }).then(() => undefined);
export const deleteSwap = (place: SwapPlace, id: string) => call('delete', { place: placeOf(place), id }).then(() => undefined);
export const reportSwap = (place: SwapPlace, id: string) => call('report', { place: placeOf(place), id }).then(() => undefined);
export const whatsAppOf = (place: SwapPlace, id: string) => call<{ whatsapp: string }>('contact', { place: placeOf(place), id }).then((r) => r.whatsapp);

/* ── The list, shared by the swap screens ── */

export type SwapList =
  | { state: 'loading'; key: string; items?: SwapItem[] }
  | { state: 'ready'; key: string; items: SwapItem[]; at: number }
  | { state: 'error'; key: string; failure: SwapFailure; items?: SwapItem[] };

let list: SwapList | null = null;
const listeners = new Set<() => void>();
const setList = (next: SwapList) => {
  list = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const getList = () => list;
export const useSwapList = (): SwapList | null => useSyncExternalStore(subscribe, getList, getList);

let reading = 0;
/** Reads the campus's requests again (the old ones stay shown while it reads). */
export async function refreshSwaps(place: SwapPlace): Promise<void> {
  const key = placeKey(place);
  const keep = list?.key === key ? list.items : undefined;
  const n = ++reading;
  setList({ state: 'loading', key, items: keep });
  try {
    const items = await fetchSwaps(place);
    if (n === reading) setList({ state: 'ready', key, items, at: Date.now() });
  } catch (e) {
    if (n === reading) setList({ state: 'error', key, failure: e instanceof SwapError ? e.kind : 'network', items: keep });
  }
}

/** Changes the shown list at once after a change of the phone's own (the server has it too). */
export function patchSwaps(place: SwapPlace, change: (items: SwapItem[]) => SwapItem[]): void {
  if (!list || list.key !== placeKey(place)) return;
  const items = change(list.items ?? []);
  setList(list.state === 'ready' ? { ...list, items } : { ...list, items });
}
