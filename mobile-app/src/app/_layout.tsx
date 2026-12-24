import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
  useFonts,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppAlertHost } from '@/components/AppAlert';
import { BlackboardSync } from '@/components/BlackboardSync';
import { IntroAnimation } from '@/components/IntroAnimation';
import { LectureAlerts } from '@/components/LectureAlerts';
import { LectureFollowUps } from '@/components/LectureFollowUps';
import { SectionWatcher } from '@/components/SectionWatcher';
import { SharedImportWatcher } from '@/components/SharedImportWatcher';
import { UpdateGate } from '@/components/UpdateGate';
import { WidgetSync } from '@/components/WidgetSync';
import { useLang, useLanguageBoot } from '@/lib/i18n';
import { markIntroDone } from '@/lib/appTours';
import { setCrashReportLanguage, startCrashReports } from '@/lib/crashReports';
import { useIsTablet } from '@/lib/layout';
import { useOtaUpdates } from '@/lib/otaUpdates';
import { setupReminders } from '@/lib/reminders';
import { sectionWatchEnabled } from '@/lib/features';
import { reminderFireDate } from '@/lib/tasks';
import { colors } from '@/lib/theme';
import { NotebookServices } from '@/notebook/NotebookServices';
import { NotebooksProvider } from '@/notebook/store/NotebooksProvider';
import { AppDataProvider } from '@/store/AppData';
import { TasksProvider, useTasks } from '@/store/Tasks';

// First, so an error anywhere during startup is reported too.
startCrashReports();

SplashScreen.preventAutoHideAsync();

/**
 * Handles the buttons on task reminders ("تم إنجاز المهمة", "ذكّرني بعد 10 دقائق"). It starts once
 * the tasks are loaded, so a button pressed while the app was closed finds its task. The button
 * titles follow the language, so it starts again when the language changes.
 */
function TaskReminderActions() {
  const { loaded, getTask, toggleDone, snooze } = useTasks();
  const lang = useLang();
  const latest = useRef({ getTask, toggleDone, snooze });
  useEffect(() => {
    latest.current = { getTask, toggleDone, snooze };
  });

  useEffect(() => {
    if (!loaded) return;
    return setupReminders({
      onDone: (id, deliveredMs) => {
        const task = latest.current.getTask(id);
        if (!task || task.done) return;
        // A repeating task ticked on a widget keeps its daily or weekly reminder, which may still
        // ring for the occurrence already finished: its "done" must not move the task again.
        const fire = reminderFireDate(task)?.getTime();
        if (task.repeat !== 'none' && deliveredMs && fire && fire > deliveredMs + 60_000) return;
        latest.current.toggleDone(id);
      },
      onSnooze: (id) => latest.current.snooze(id),
    });
  }, [loaded, lang]);

  return null;
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  const langReady = useLanguageBoot();
  const lang = useLang();
  useEffect(() => setCrashReportLanguage(lang), [lang]);
  // Over-the-air updates: downloaded in the background, shown the next time the app opens.
  useOtaUpdates();
  // On an iPad the task editor fills the screen (a page sheet there is a small card in the middle).
  const tablet = useIsTablet();
  // The opening animation plays once per app start (not when the language changes).
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    if ((loaded || error) && langReady) SplashScreen.hideAsync();
  }, [loaded, error, langReady]);

  if ((!loaded && !error) || !langReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppDataProvider>
          <TasksProvider>
            {/* The notebook store sits outside <View key={lang}>: a language switch keeps the library and open notebooks. */}
            <NotebooksProvider>
              {/* The notebook's app-wide services (recorder host, cover worker, backup, boot steps); null on web. */}
              <NotebookServices />
              <TaskReminderActions />
              <LectureFollowUps />
              <LectureAlerts />
              <WidgetSync />
              <BlackboardSync />
              <SharedImportWatcher />
              {/* Re-reads the offered courses while a course is watched (the bell on the course list). */}
              {sectionWatchEnabled() ? <SectionWatcher /> : null}
              <StatusBar style="dark" />
              {/* Changing the language remounts every screen so text and layout direction update. */}
              <View key={lang} style={{ flex: 1 }}>
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="import" options={{ presentation: 'fullScreenModal' }} />
                  <Stack.Screen name="import-shared" options={{ presentation: 'fullScreenModal' }} />
                  <Stack.Screen name="watch" />
                  <Stack.Screen name="swap" />
                  <Stack.Screen name="swap-add" />
                  <Stack.Screen name="swap-mine" />
                  <Stack.Screen name="add-course" />
                  <Stack.Screen name="builder" />
                  <Stack.Screen name="builder-results" />
                  <Stack.Screen name="summary" />
                  <Stack.Screen name="export" />
                  <Stack.Screen name="calendar" />
                  <Stack.Screen name="study-plan" />
                  <Stack.Screen name="gpa" />
                  <Stack.Screen name="absence" />
                  <Stack.Screen name="tutorials" />
                  <Stack.Screen name="contact" />
                  <Stack.Screen name="feedback" />
                  <Stack.Screen name="reviews" />
                  <Stack.Screen name="blackboard" />
                  <Stack.Screen name="notebook" />
                  <Stack.Screen
                    name="task"
                    options={{
                      presentation: tablet ? 'fullScreenModal' : 'modal',
                      contentStyle: { backgroundColor: colors.surface },
                    }}
                  />
                </Stack>
              </View>
              <UpdateGate />
              {/* Android's confirm dialogs, drawn in the app's direction (appAlert). */}
              <AppAlertHost />
              {introDone ? null : (
                <IntroAnimation
                  onDone={() => {
                    setIntroDone(true);
                    markIntroDone();
                  }}
                />
              )}
            </NotebooksProvider>
          </TasksProvider>
        </AppDataProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
