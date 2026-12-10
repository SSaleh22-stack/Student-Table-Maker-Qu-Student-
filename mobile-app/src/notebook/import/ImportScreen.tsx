/**
 * /notebook/import?source=pdf|scan|photos|camera&loc=<encodeLoc> (Figma 04 tiles): opens the
 * picker, the scanner or the camera, imports into a new notebook at `loc` (default 'بدون مجلد') and
 * opens it in place of this screen. A transparent modal route: until there is progress to show, only
 * the system picker is visible.
 *
 * WHEN THE PICKER OPENS. Only once this screen has finished appearing (the stack's 'transitionEnd',
 * plus a short settle; a fallback timer in case the event never comes). iOS presents the picker from
 * the top view controller, which is this see-through modal; asked while the modal was still fading in,
 * UIKit dropped the presentation without an error, so the picker never showed, its promise never
 * settled, and this invisible screen stayed on top taking every touch (the iPad "frozen app" of the
 * 1.0.5 QA: PDF and photos; the scanner most likely got away with it because building VisionKit's
 * camera view controller takes long enough that it presents after the fade).
 *
 * NEVER STUCK. Until the picker has answered, the whole screen is one invisible "close" button.
 * A system picker sits above this screen and takes the touches itself, so a touch that reaches us means
 * no picker is showing: the screen closes and the app works again. (No timer closes it: iOS gives no
 * sign that the picker is up, and closing this screen would also close a picker the student is still
 * browsing.)
 *
 * The password prompt, the low-storage warning and an error dialog render here (useImportUi).
 */
import { router, useNavigation, type Href, type NativeStackNavigationProp } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tr } from '@/lib/i18n';
import { colors, shadow } from '@/lib/theme';
import { isImportSource, type ImportSource } from '@/notebook/core/contracts/importing';
import { decodeLoc, type LocationKey } from '@/notebook/core/model';
import { openNotebook } from '@/notebook/nav';
import { nbRadius } from '@/notebook/theme';
import { useNotebooks } from '@/notebook/store/hooks';
import { DialogFrame } from '@/notebook/ui/ConfirmDialog';
import { PillButton } from '@/notebook/ui/CircleButton';

import { importFromSource } from './importFromSource';
import { importFailureText } from './importPdf';
import { ImportProgress, useImportUi } from './ImportProgress';

const LIBRARY = '/notebook' as Href;

/** After 'transitionEnd': lets UIKit finish the modal's presentation before the picker is presented. */
const SETTLE_MS = Platform.OS === 'ios' ? 120 : 0;
/** Opens the picker anyway when 'transitionEnd' never arrives (the fade takes about 350 ms). */
const APPEAR_FALLBACK_MS = Platform.OS === 'ios' ? 1200 : 600;

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace(LIBRARY);
}

export interface ImportScreenProps {
  source: string | undefined;
  /** An encodeLoc string. */
  loc: string | undefined;
}

export function ImportScreen({ source, loc }: ImportScreenProps) {
  const store = useNotebooks();
  const imp = useImportUi();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, object | undefined>>>();
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(true);
  /** This screen has finished appearing: the picker may be presented from it. */
  const [shown, setShown] = useState(false);
  /** The picker, scanner or camera came back (the import, if any, is running). */
  const [answered, setAnswered] = useState(false);
  const started = useRef(false);
  const alive = useRef(true);

  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  useEffect(() => {
    let done = false;
    let settle: ReturnType<typeof setTimeout> | null = null;
    const show = () => {
      if (done) return;
      done = true;
      setShown(true);
    };
    const unsub = navigation.addListener('transitionEnd', (e) => {
      if (e.data.closing || done || settle) return;
      settle = setTimeout(show, SETTLE_MS);
    });
    const fallback = setTimeout(show, APPEAR_FALLBACK_MS);
    return () => {
      done = true;
      unsub();
      clearTimeout(fallback);
      if (settle) clearTimeout(settle);
    };
  }, [navigation]);

  useEffect(() => {
    // Not after the screen was closed by a touch (it may still be fading out).
    if (started.current || !store.loaded || !shown || !alive.current) return;
    started.current = true;
    if (!isImportSource(source)) {
      leave();
      return;
    }
    const location: LocationKey = (loc ? decodeLoc(loc) : null) ?? { kind: 'unfiled' };
    const src: ImportSource = source;
    const onPicked = () => {
      if (alive.current) setAnswered(true);
    };
    void importFromSource(src, { location }, imp.ui, { onPicked }).then((r) => {
      if (!alive.current) return;
      setAnswered(true);
      setRunning(false);
      if (r.ok) {
        openNotebook(r.notebookId, { replace: true });
        return;
      }
      const text = importFailureText(r.reason, src === 'pdf' ? 'pdf' : 'image');
      if (text) setError(text);
      else leave();
    });
    // imp.ui is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.loaded, shown, source, loc]);

  const progress = running ? imp.progress : null;
  // Until the picker has answered (the fade, then the picker): a touch that reaches this screen means no
  // picker is in front of it, so it closes instead of leaving an invisible screen over the app.
  const closable = running && !answered;

  return (
    <View style={styles.root} pointerEvents="box-none">
      {closable ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            alive.current = false;
            leave();
          }}
          accessibilityRole="button"
          accessibilityLabel={tr('إغلاق الاستيراد', 'Close import')}
        />
      ) : null}
      {progress ? (
        <View style={[StyleSheet.absoluteFill, styles.backdrop, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
          <View style={[styles.card, shadow]}>
            <ImportProgress info={progress} hint={false} />
          </View>
        </View>
      ) : null}
      {imp.dialogs}
      <DialogFrame
        visible={!!error}
        title={tr('تعذّر الاستيراد', 'Import failed')}
        message={error ?? undefined}
        icon="alert"
        tone="warn"
        onDismiss={leave}
        actions={<PillButton label={tr('حسناً', 'OK')} onPress={leave} block />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  backdrop: { backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  card: { width: '100%', maxWidth: 440, backgroundColor: colors.surface, borderRadius: nbRadius.modal, padding: 24 },
});
