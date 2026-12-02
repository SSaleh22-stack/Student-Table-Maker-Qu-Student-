/**
 * A small iCalendar (.ics, RFC 5545) reader for the Blackboard calendar feed: just the events,
 * with their text unescaped and their start and end turned into instants.
 *
 * No app imports, so the tests can run it in Node.
 *
 * Times:
 * - '20261205T205900Z' is UTC.
 * - '20261205T235900' with TZID=Asia/Riyadh (or any Saudi / Arab Standard Time name) is UTC+3,
 *   which has no daylight saving. Other zones are read with Intl when the engine knows them.
 * - Without Z or TZID ("floating"), and for zones nobody knows, it is the phone's own clock.
 * - VALUE=DATE ('20261205') is an all-day date.
 */

export interface IcsTime {
  /** The instant (for an all-day date: local midnight of that day). */
  at: Date;
  allDay: boolean;
}

export interface IcsEvent {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  url?: string;
  categories: string[];
  start?: IcsTime;
  end?: IcsTime;
  /** Every property as read (first value of each name, unescaped), for fields not listed above. */
  props: Record<string, string>;
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Lines folded with CRLF + space (or tab) are joined back, and blank lines are dropped. */
export const unfold = (text: string): string[] =>
  text
    .replace(/^﻿/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    .filter((l) => l.trim() !== '');

/** NAME;P1=a;P2="b:c":value. The value starts at the first ':' outside quotes. */
export const parseLine = (line: string): Prop | null => {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts: string[] = [];
  let cur = '';
  quoted = false;
  for (const c of head) {
    if (c === '"') quoted = !quoted;
    if (c === ';' && !quoted) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  const name = parts[0].trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq <= 0) continue;
    params[p.slice(0, eq).trim().toUpperCase()] = p.slice(eq + 1).trim().replace(/^"|"$/g, '');
  }
  return { name, params, value };
};

/** TEXT values: '\n' / '\N' are new lines, '\,' '\;' '\\' are the characters themselves. */
export const unescapeText = (v: string): string => v.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));

const SAUDI_ZONE = /riyadh|arab standard|arabian standard|\bast\b|gmt\+0?3|utc\+0?3|\+03:?00/i;

/** Minutes the zone is ahead of UTC at a given instant, from Intl; null when the engine does not know it. */
const intlOffset = (zone: string, utcMs: number): number | null => {
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts: Record<string, number> = {};
    for (const p of f.formatToParts(new Date(utcMs))) if (p.type !== 'literal') parts[p.type] = Number(p.value);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
    const off = Math.round((asUtc - utcMs) / 60000);
    return Number.isFinite(off) ? off : null;
  } catch {
    return null;
  }
};

/** Reads DTSTART / DTEND / DUE. Null when the value is not a date. */
export const parseIcsTime = (value: string, params: Record<string, string> = {}): IcsTime | null => {
  const v = value.trim();
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (d || params.VALUE === 'DATE') {
    const m = d ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) return null;
    return { at: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), allDay: true };
  }
  const t = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(v);
  if (!t) return null;
  const [y, mo, da, h, mi, s] = [t[1], t[2], t[3], t[4], t[5], t[6] ?? '0'].map(Number);
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59 || s > 60) return null;
  const wall = Date.UTC(y, mo - 1, da, h, mi, s);
  if (t[7]) return { at: new Date(wall), allDay: false };
  const zone = params.TZID;
  if (zone) {
    if (SAUDI_ZONE.test(zone)) return { at: new Date(wall - 180 * 60000), allDay: false };
    // The wall time minus the zone's offset; checked once more at the found instant (DST edges).
    const first = intlOffset(zone, wall);
    if (first !== null) {
      const second = intlOffset(zone, wall - first * 60000);
      return { at: new Date(wall - (second ?? first) * 60000), allDay: false };
    }
  }
  return { at: new Date(y, mo - 1, da, h, mi, s), allDay: false };
};

/** Every VEVENT in the file. Events without a UID or a start are still returned (the caller decides). */
export const parseIcs = (text: string): IcsEvent[] => {
  const events: IcsEvent[] = [];
  let cur: { props: Prop[] } | null = null;
  // Nested components inside an event (VALARM) are skipped.
  let nested = 0;
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      const what = p.value.trim().toUpperCase();
      if (what === 'VEVENT' && !cur) cur = { props: [] };
      else if (cur) nested++;
      continue;
    }
    if (p.name === 'END') {
      const what = p.value.trim().toUpperCase();
      if (cur && nested > 0) nested--;
      else if (cur && what === 'VEVENT') {
        events.push(toEvent(cur.props));
        cur = null;
      }
      continue;
    }
    if (cur && nested === 0) cur.props.push(p);
  }
  return events;
};

/** A comma list where '\,' is a comma inside an item (kept escaped for unescapeText). */
const splitList = (v: string): string[] => {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '\\' && i + 1 < v.length) {
      cur += v[i] + v[i + 1];
      i++;
    } else if (v[i] === ',') {
      out.push(cur);
      cur = '';
    } else cur += v[i];
  }
  out.push(cur);
  return out;
};

const toEvent = (props: Prop[]): IcsEvent => {
  const first = (name: string) => props.find((p) => p.name === name);
  const text = (name: string) => {
    const p = first(name);
    const v = p ? unescapeText(p.value).trim() : '';
    return v || undefined;
  };
  const time = (name: string) => {
    const p = first(name);
    return p ? parseIcsTime(p.value, p.params) ?? undefined : undefined;
  };
  const all: Record<string, string> = {};
  for (const p of props) if (!(p.name in all)) all[p.name] = unescapeText(p.value);
  const categories = props
    .filter((p) => p.name === 'CATEGORIES')
    .flatMap((p) => splitList(p.value).map((c) => unescapeText(c).trim()))
    .filter(Boolean);
  return {
    uid: text('UID') ?? '',
    summary: text('SUMMARY') ?? '',
    description: text('DESCRIPTION'),
    location: text('LOCATION'),
    url: text('URL'),
    categories,
    start: time('DTSTART') ?? time('DUE'),
    end: time('DTEND'),
    props: all,
  };
};
