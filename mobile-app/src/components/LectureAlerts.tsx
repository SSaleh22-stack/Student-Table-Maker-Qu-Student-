/**
 * Keeps the before-lecture alerts (lib/lectureAlerts.ts) in step with the setting, the timetable and
 * the academic calendar on iOS. Mounted once in the root layout; renders nothing.
 *
 * On Android the native module schedules them from the widget snapshot (WidgetSync writes the
 * setting into it), so this does nothing there.
 */
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useAcademicCalendar } from '@/lib/calendar/useAcademicCalendar';
import { cancelLectureAlerts, syncLectureAlerts } from '@/lib/lectureAlerts';
import { lectureSlots } from '@/lib/lectureFollowUps';
import { useLang } from '@/lib/i18n';
import type { Course } from '@/lib/types';
import { lectureAlertEnabled } from '@/lib/features';
import { useAppData } from '@/store/AppData';

export function LectureAlerts() {
  const { ready, settings, chosen } = useAppData();
  // Off while its release switch is off (lib/features.ts), even if an earlier test build turned it on.
  const on = settings.lectureAlert && lectureAlertEnabled();
  const slots = lectureSlots(settings.lectureFollowUp, on).alert;

  useEffect(() => {
    if (ready && !on) cancelLectureAlerts();
  }, [ready, on]);

  if (Platform.OS !== 'ios' || !ready || !on) return null;
  return <Scheduler chosen={chosen} slots={slots} />;
}

function Scheduler({ chosen, slots }: { chosen: Course[]; slots: number }) {
  const { calendar } = useAcademicCalendar();
  const lang = useLang();
  const [wake, setWake] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setWake((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    syncLectureAlerts(chosen, calendar.sections, slots);
  }, [chosen, calendar.sections, lang, wake, slots]);

  return null;
}
