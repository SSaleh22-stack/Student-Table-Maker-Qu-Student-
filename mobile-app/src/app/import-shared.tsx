import { File } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { ImportedSheet } from '@/components/ImportedSheet';
import { PageExtractor } from '@/components/PageExtractor';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { parsePortalMessage } from '@/lib/portal/portal';
import { htmlFromSavedPage } from '@/lib/portal/savedPage';
import { takeIncomingPage, takeSafariImport, type IncomingPage } from '@/lib/portal/sharedImport';
import { row } from '@/lib/rtl';
import { colors, shadow } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { useAppData } from '@/store/AppData';

type State =
  | { kind: 'reading' }
  | { kind: 'extracting'; html: string }
  | { kind: 'done'; courses: Course[] }
  | { kind: 'empty' }
  | { kind: 'error'; message: string };

const NO_COURSES = () =>
  tr(
    'لم نجد مقررات في هذه الصفحة. افتح صفحة «المقررات المطروحة وفق الخطة» بعد تسجيل الدخول، وانتظر ظهور الجدول، ثم أرسلها مرة أخرى.',
    'No courses found on this page. Open the “Offered courses by plan” page after signing in, wait for the table to show, then send it again.',
  );

/** Reads the saved page's text, then lets go of the file (the share cache, or the app's own copy). */
async function readPage(page: IncomingPage): Promise<string> {
  try {
    return await new File(page.uri).text();
  } finally {
    try {
      if (page.sharedPayload) Sharing.clearSharedPayloads();
      if (page.ownCopy) new File(page.uri).delete();
    } catch {
      // Cleaning up never stops the import.
    }
  }
}

/**
 * Courses handed to the app without signing in inside it (lib/portal/sharedImport): from Safari
 * (qustudent://import-shared, after the Safari extension or the share action) or from a page
 * saved in Chrome (shared, opened with the app, or picked on the import screen).
 */
export default function ImportSharedScreen() {
  const win = useWindowDimensions();
  const { importCourses } = useAppData();
  const [state, setState] = useState<State>({ kind: 'reading' });
  const busy = useRef(false);

  const finish = useCallback(
    (courses: Course[]) => {
      if (courses.length === 0) {
        setState({ kind: 'error', message: NO_COURSES() });
        return;
      }
      importCourses(courses);
      setState({ kind: 'done', courses });
    },
    [importCourses],
  );

  /** Takes whatever is waiting (a saved page first, then Safari's hand-off). */
  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const page = takeIncomingPage();
      if (page) {
        setState({ kind: 'reading' });
        let text: string;
        try {
          text = await readPage(page);
        } catch {
          setState({ kind: 'error', message: tr('تعذّر قراءة الملف. حاول مرة أخرى.', 'Could not read the file. Try again.') });
          return;
        }
        const html = htmlFromSavedPage(text);
        if (!html) {
          setState({
            kind: 'error',
            message: tr(
              'هذا الملف ليس صفحة محفوظة. احفظ صفحة المقررات المطروحة من Chrome بزر التنزيل ⬇ ثم اخترها.',
              'This file is not a saved page. Save the offered courses page in Chrome with the download button ⬇, then choose it.',
            ),
          });
          return;
        }
        setState({ kind: 'extracting', html });
        return;
      }
      const courses = takeSafariImport();
      if (courses) {
        finish(courses);
        return;
      }
      setState((s) => (s.kind === 'reading' ? { kind: 'empty' } : s));
    } finally {
      busy.current = false;
    }
  }, [finish]);

  useEffect(() => {
    void check();
    // Safari may hand off again while this screen is open (the student went back and re-sent).
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void check();
    });
    return () => sub.remove();
  }, [check]);

  const onPageMessage = useCallback(
    (data: string) => {
      const msg = parsePortalMessage(data);
      if (!msg || msg.type === 'scan') return;
      if (msg.type === 'error') {
        setState({ kind: 'error', message: tr('تعذّر قراءة المقررات من هذه الصفحة.', 'Could not read the courses from this page.') });
        return;
      }
      finish(msg.courses);
    },
    [finish],
  );

  const toImport = () => router.replace('/import');

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton icon="x" label={tr('إغلاق', 'Close')} tone="muted" onPress={goBack} />
        <AppText weight="bold" size={15} align="center" style={{ flex: 1 }}>
          {tr('استيراد المقررات', 'Import courses')}
        </AppText>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.body}>
        {state.kind === 'reading' || state.kind === 'extracting' ? (
          <View style={[styles.card, shadow]}>
            <ActivityIndicator color={colors.accent} />
            <AppText weight="semibold" size={15} align="center">
              {tr('نقرأ المقررات من الصفحة…', 'Reading the courses from the page…')}
            </AppText>
          </View>
        ) : state.kind === 'empty' || state.kind === 'error' ? (
          <View style={[styles.card, shadow]}>
            <Icon name="alert" size={26} color={state.kind === 'error' ? colors.clash : colors.muted} />
            <AppText weight="semibold" size={15} align="center">
              {state.kind === 'error'
                ? state.message
                : tr(
                    'لا توجد مقررات بانتظار الاستيراد. أرسل صفحة المقررات المطروحة من متصفحك أولًا.',
                    'No courses are waiting to be imported. Send the offered courses page from your browser first.',
                  )}
            </AppText>
            <Button label={tr('طرق الاستيراد', 'Ways to import')} icon="download" variant="soft" onPress={toImport} />
          </View>
        ) : null}
      </View>

      {state.kind === 'extracting' ? <PageExtractor html={state.html} onMessage={onPageMessage} /> : null}

      {state.kind === 'done' ? (
        <ImportedSheet
          courses={state.courses}
          short={win.height < 520}
          onDone={() => router.dismissTo('/timetable')}
          onAgain={toImport}
          againLabel={tr('استيراد من جديد', 'Import again')}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  body: { flex: 1, justifyContent: 'center', padding: 20 },
  card: { alignItems: 'center', gap: 12, padding: 22, borderRadius: 22, backgroundColor: colors.surface },
});
