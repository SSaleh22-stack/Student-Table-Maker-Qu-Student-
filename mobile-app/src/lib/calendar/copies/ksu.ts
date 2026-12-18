/**
 * King Saud University's academic calendar as its page (https://dar.ksu.edu.sa/ar/academictable) showed it on
 * 15 December 2026, read by universityParsers.ts. Used until the app reads the live page (offline,
 * first use, or the page changed shape). Regenerate it by running the reader on the page again.
 */
import type { CalendarSection } from '../parse.ts';

export const KSU_COPY_DATE = '2026-12-15';

export const KSU_CALENDAR: CalendarSection[] = [
  {
    "title": "التقويم الأكاديمي للعام الدراسي 2026/2027م — المرحلة الجامعية",
    "kind": "undergrad",
    "events": [
      {
        "title": "الفرصة الإضافية/إعادة القيد (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-07-26"
        },
        "end": {
          "weekday": "الأربعاء",
          "hijri": "",
          "iso": "2026-08-19"
        },
        "holiday": false
      },
      {
        "title": "الدراسة طالباً زائراً في جامعة أخرى (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-07-26"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2026-08-20"
        },
        "holiday": false
      },
      {
        "title": "الدراسة طالباً زائراً من خارج الجامعة (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-08-09"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2026-08-20"
        },
        "holiday": false
      },
      {
        "title": "تأجيل الفصل الدراسي (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-07-26"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2026-08-29"
        },
        "holiday": false
      },
      {
        "title": "تقديم السجل الأكاديمي للفصل السابق لطالب الجامعة الزائر (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-07-26"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2026-09-03"
        },
        "holiday": false
      },
      {
        "title": "الانسحاب من الجامعة (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-07-26"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2026-12-10"
        },
        "holiday": false
      },
      {
        "title": "الاعفاء عن مقرر دراسي للفصل الدراسي الأول",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-08-02"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2026-08-27"
        },
        "holiday": false
      },
      {
        "title": "المعادلات الداخلية والخارجية للمقررات الدراسية (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-08-16"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2026-09-10"
        },
        "holiday": false
      },
      {
        "title": "الحذف والإضافة للمقررات الدراسية من خلال البوابة الإلكترونية (وفق الجدول الزمني للتسجيل) (الفصل الأول)",
        "start": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2026-08-18"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2026-08-22"
        },
        "holiday": false
      },
      {
        "title": "بداية الفصل الدراسي الأول",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-08-23"
        },
        "holiday": false
      },
      {
        "title": "الاعتذار عن مقرر دراسي / فصل دراسي (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-09-13"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2026-11-28"
        },
        "holiday": false
      },
      {
        "title": "الاعتذار عن مقرر دراسي / سنة دراسية (النظام السنوي) (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-09-13"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-04-24"
        },
        "holiday": false
      },
      {
        "title": "إجازة اليوم الوطني",
        "start": {
          "weekday": "الأربعاء",
          "hijri": "",
          "iso": "2026-09-23"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2026-09-26"
        },
        "holiday": true
      },
      {
        "title": "تقديم أعذار الغياب للكلية وطلب الاستثناء من الحرمان في المقرر الدراسي (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-09-27"
        },
        "end": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2026-12-08"
        },
        "holiday": false
      },
      {
        "title": "التحويل الداخلي بين الكليات والبرامج الدراسية (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-10-25"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "",
          "iso": "2026-12-28"
        },
        "holiday": false
      },
      {
        "title": "إدخال رغبات التخصيص/ طلبات التحويل بين مسارات السنة الأولى المشتركة (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-10-25"
        },
        "end": {
          "weekday": "الأربعاء",
          "hijri": "",
          "iso": "2026-12-23"
        },
        "holiday": false
      },
      {
        "title": "إجازة الخريف",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-11-22"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2026-11-28"
        },
        "holiday": true
      },
      {
        "title": "أسبوع التعزيز الأكاديمي (الفصل الأول)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-06"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2026-12-12"
        },
        "holiday": false
      },
      {
        "title": "الاختبارات النهائية للفصل الدراسي الأول",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-13"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-01-02"
        },
        "holiday": false
      },
      {
        "title": "إجازة منتصف العام الدراسي",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-01-03"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-01-09"
        },
        "holiday": true
      },
      {
        "title": "الفرصة الإضافية/إعادة القيد (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-11-29"
        },
        "end": {
          "weekday": "الأربعاء",
          "hijri": "",
          "iso": "2027-01-06"
        },
        "holiday": false
      },
      {
        "title": "الدراسة طالباً زائراً في جامعة أخرى (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-11-29"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-01-07"
        },
        "holiday": false
      },
      {
        "title": "الدراسة طالباً زائراً من خارج الجامعة (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-13"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-01-07"
        },
        "holiday": false
      },
      {
        "title": "تأجيل الفصل الدراسي (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-13"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-01-16"
        },
        "holiday": false
      },
      {
        "title": "الاعفاء عن مقرر دراسي للفصل الدراسي الثاني",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-13"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-01-14"
        },
        "holiday": false
      },
      {
        "title": "تقديم السجل الأكاديمي للفصل السابق لطالب الجامعة الزائر (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-27"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-01-21"
        },
        "holiday": false
      },
      {
        "title": "المعادلات الداخلية والخارجية للمقررات الدراسية (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-27"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-01-28"
        },
        "holiday": false
      },
      {
        "title": "الانسحاب من الجامعة (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2026-12-27"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-06-03"
        },
        "holiday": false
      },
      {
        "title": "الحذف والإضافة للمقررات الدراسية من خلال البوابة الإلكترونية (وفق الجدول الزمني للتسجيل) (الفصل الثاني)",
        "start": {
          "weekday": "الاثنين",
          "hijri": "",
          "iso": "2027-01-04"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-01-09"
        },
        "holiday": false
      },
      {
        "title": "بداية الفصل الدراسي الثاني",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-01-10"
        },
        "holiday": false
      },
      {
        "title": "الاعتذار عن مقرر دراسي / فصل دراسي (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-01-31"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-05-22"
        },
        "holiday": false
      },
      {
        "title": "إجازة عيد الفطر المبارك",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-02-14"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-03-13"
        },
        "holiday": true
      },
      {
        "title": "تقديم أعذار الغياب للكلية وطلب الاستثناء من الحرمان في المقرر الدراسي (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-02-14"
        },
        "end": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2027-06-01"
        },
        "holiday": false
      },
      {
        "title": "التحويل الخارجي إلى الجامعة (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-02-21"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-03-25"
        },
        "holiday": false
      },
      {
        "title": "التحويل الداخلي بين الكليات والبرامج الدراسية (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-04-11"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "",
          "iso": "2027-06-21"
        },
        "holiday": false
      },
      {
        "title": "إدخال رغبات التخصيص/ طلبات التحويل بين مسارات السنة الأولى المشتركة (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-04-11"
        },
        "end": {
          "weekday": "الأربعاء",
          "hijri": "",
          "iso": "2027-06-16"
        },
        "holiday": false
      },
      {
        "title": "إجازة عيد الأضحى المبارك",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-05-09"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-05-22"
        },
        "holiday": true
      },
      {
        "title": "أسبوع التعزيز الأكاديمي (الفصل الثاني)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-05-30"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-06-05"
        },
        "holiday": false
      },
      {
        "title": "الاختبارات النهائية للفصل الدراسي الثاني",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-06-06"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-06-19"
        },
        "holiday": false
      },
      {
        "title": "إجازة نهاية العام الدراسي",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-06-20"
        },
        "end": {
          "weekday": "السبت",
          "hijri": "",
          "iso": "2027-08-28"
        },
        "holiday": true
      },
      {
        "title": "الفرصة الإضافية/إعادة القيد (الفصل الصيفي)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-05-23"
        },
        "end": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2027-06-22"
        },
        "holiday": false
      },
      {
        "title": "الدراسة طالباً زائراً في جامعة أخرى (الفصل الصيفي)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-05-23"
        },
        "end": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2027-06-22"
        },
        "holiday": false
      },
      {
        "title": "الحذف والإضافة للمقررات الدراسية من خلال البوابة الإلكترونية (الفصل الصيفي)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-06-20"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "",
          "iso": "2027-06-21"
        },
        "holiday": false
      },
      {
        "title": "بداية الفصل الصيفي",
        "start": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2027-06-22"
        },
        "holiday": false
      },
      {
        "title": "الاعتذار عن مقرر دراسي / فصل دراسي (الفصل الصيفي)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-07-04"
        },
        "end": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2027-08-03"
        },
        "holiday": false
      },
      {
        "title": "تقديم أعذار الغياب للكلية وطلب الاستثناء من الحرمان في المقرر الدراسي (الفصل الصيفي)",
        "start": {
          "weekday": "الأحد",
          "hijri": "",
          "iso": "2027-07-11"
        },
        "end": {
          "weekday": "الاثنين",
          "hijri": "",
          "iso": "2027-08-09"
        },
        "holiday": false
      },
      {
        "title": "الاختبارات النهائية للفصل الصيفي",
        "start": {
          "weekday": "الثلاثاء",
          "hijri": "",
          "iso": "2027-08-10"
        },
        "end": {
          "weekday": "الخميس",
          "hijri": "",
          "iso": "2027-08-12"
        },
        "holiday": false
      }
    ]
  }
];
