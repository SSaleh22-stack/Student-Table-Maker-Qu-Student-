/**
 * Where each university's academic calendar comes from (the universities the app offers:
 * PICKER_UNIVERSITIES in lib/portal/universities.ts). Checked on 15 December 2026.
 *
 * - `live`: an HTML page the app reads itself and keeps on the device (parse.ts for Qassim
 *   University, universityParsers.ts for the others). Each also has `copy`, what the page showed
 *   when the app was built, for offline and first use or a page that changed shape.
 * - `copy` alone: the calendar typed into the app from the university's official file (Al Fayha's
 *   are pictures), updated with an over-the-air update when the university publishes a new one.
 * - No source: the screen says the university hasn't published a calendar and links its website.
 */
import { universityById, universityDomainOf } from '@/lib/portal/universities';

import { FAYHA_CALENDAR, FAYHA_COPY_DATE } from './copies/fayha';
import { IU_CALENDAR, IU_COPY_DATE } from './copies/iu';
import { KSU_CALENDAR, KSU_COPY_DATE } from './copies/ksu';
import { PSAU_CALENDAR, PSAU_COPY_DATE } from './copies/psau';
import { PSU_CALENDAR, PSU_COPY_DATE } from './copies/psu';
import { CALENDAR_URL, parseAcademicCalendar, type CalendarSection } from './parse';
import { CALENDAR_SNAPSHOT, CALENDAR_SNAPSHOT_DATE } from './snapshot';
import { parseIuCalendar, parseKsuCalendar, parsePsauCalendar, parsePsuCalendar } from './universityParsers';

export interface CalendarSource {
  /** The official calendar (page or file), for «فتح في موقع الجامعة» */
  pageUrl: string;
  /** The university's own website */
  site: string;
  live?: { url: string; parse: (html: string) => CalendarSection[] };
  /** The copy in the app and the day it was taken (YYYY-MM-DD) */
  copy?: { sections: CalendarSection[]; date: string };
}

const KSU_URL = 'https://dar.ksu.edu.sa/ar/academictable';
const PSAU_URL = 'https://www.psau.edu.sa/dar/ar/academic-calendar';
const PSU_URL = 'https://psu.edu.sa/ar/academiccalendar';
/** The portal's public «التقويم الجامعي» (the bachelor's current term) */
const IU_URL = 'https://eduportal.iu.edu.sa/iu/ui/guest/academic_calendar/index/academicCalendarIndex.faces';

export const CALENDAR_SOURCES: Readonly<Record<string, CalendarSource>> = {
  qu: {
    pageUrl: CALENDAR_URL,
    site: 'https://www.qu.edu.sa/',
    live: { url: CALENDAR_URL, parse: parseAcademicCalendar },
    copy: { sections: CALENDAR_SNAPSHOT, date: CALENDAR_SNAPSHOT_DATE },
  },
  ksu: {
    pageUrl: KSU_URL,
    site: 'https://ksu.edu.sa/',
    live: { url: KSU_URL, parse: parseKsuCalendar },
    copy: { sections: KSU_CALENDAR, date: KSU_COPY_DATE },
  },
  psau: {
    pageUrl: PSAU_URL,
    site: 'https://www.psau.edu.sa/',
    live: { url: PSAU_URL, parse: parsePsauCalendar },
    copy: { sections: PSAU_CALENDAR, date: PSAU_COPY_DATE },
  },
  psu: {
    pageUrl: PSU_URL,
    site: 'https://psu.edu.sa/',
    live: { url: PSU_URL, parse: parsePsuCalendar },
    copy: { sections: PSU_CALENDAR, date: PSU_COPY_DATE },
  },
  iu: {
    pageUrl: IU_URL,
    site: 'https://iu.edu.sa/',
    live: { url: IU_URL, parse: parseIuCalendar },
    copy: { sections: IU_CALENDAR, date: IU_COPY_DATE },
  },
  fayha: {
    pageUrl: 'https://fayha.edu.sa/admissions/calendar/',
    site: 'https://fayha.edu.sa/',
    copy: { sections: FAYHA_CALENDAR, date: FAYHA_COPY_DATE },
  },
};

/**
 * A university's calendar source. One with none (a university shown later, before its calendar is
 * added) gets only its website, for the screen's «لم تنشر الجامعة تقويمها بعد».
 */
export const calendarSource = (id: string): CalendarSource | undefined => {
  const known = CALENDAR_SOURCES[id];
  if (known) return known;
  const u = universityById(id);
  if (!u) return undefined;
  const site = `https://${universityDomainOf(u)}/`;
  return { pageUrl: site, site };
};
