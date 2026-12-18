/**
 * Islamic University of Madinah's academic calendar as its page (https://eduportal.iu.edu.sa/iu/ui/guest/academic_calendar/index/academicCalendarIndex.faces) showed it on
 * 15 December 2026, read by universityParsers.ts. Used until the app reads the live page (offline,
 * first use, or the page changed shape). Regenerate it by running the reader on the page again.
 */
import type { CalendarSection } from '../parse.ts';

export const IU_COPY_DATE = '2026-12-15';

export const IU_CALENDAR: CalendarSection[] = [
  {
    "title": "التقويم الأكاديمي للفصل الثاني للعام الجامعي 1448هـ — المرحلة الجامعية",
    "kind": "undergrad",
    "events": [
      {
        "title": "قبول الطلبة",
        "start": {
          "weekday": "الأحد",
          "hijri": "1448/05/21",
          "iso": "2026-11-01"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "1448/07/10",
          "iso": "2026-12-19"
        },
        "holiday": false
      },
      {
        "title": "بداية الفصل الدراسي",
        "start": {
          "weekday": "الأحد",
          "hijri": "1448/07/11",
          "iso": "2026-12-20"
        },
        "holiday": false
      },
      {
        "title": "نهاية الفصل الدراسي",
        "start": {
          "weekday": "الجمعة",
          "hijri": "1448/12/01",
          "iso": "2027-05-07"
        },
        "holiday": false
      },
      {
        "title": "الحذف والاضافة",
        "start": {
          "weekday": "الثلاثاء",
          "hijri": "1448/07/06",
          "iso": "2026-12-15"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "1448/07/12",
          "iso": "2026-12-21"
        },
        "holiday": false
      },
      {
        "title": "تغيير التخصص",
        "start": {
          "weekday": "الأحد",
          "hijri": "1448/07/04",
          "iso": "2026-12-13"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "1448/07/12",
          "iso": "2026-12-21"
        },
        "holiday": false
      },
      {
        "title": "تأجيل الدراسة",
        "start": {
          "weekday": "الأحد",
          "hijri": "1448/07/04",
          "iso": "2026-12-13"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "1448/07/12",
          "iso": "2026-12-21"
        },
        "holiday": false
      }
    ]
  }
];
