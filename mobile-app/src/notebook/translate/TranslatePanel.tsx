/**
 * The translation panel («ترجمة»), opened by the header button (empty) or by «ترجمة» on a selection
 * (filled with the selected text, translated at once).
 *
 * - Direction: Arabic to English when the text has more Arabic letters, else English to Arabic
 *   (core/translate/text.ts detectDirection). The direction chip swaps it by hand until the text is
 *   cleared or a new selection is sent.
 * - Typing translates after a short pause (TYPE_PAUSE_MS); a newer request replaces an older one.
 * - The result can be copied («نسخ») or added to the page («إضافة إلى الصفحة», translate/
 *   placeTranslation.ts): next to the original when it came from a selection, else in the middle of
 *   the page in view.
 * - The first use of a language pair downloads it once (iOS shows its own sheet); a note says so.
 *
 * Tablets: a window dragged by its top, like the floating calculator (its spot is kept while the app
 * runs). Phones: a bottom sheet that sits on the keyboard while it is up (the app draws edge to edge,
 * so the window does not shrink for the keyboard on Android either).
 */
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { tr } from '@/lib/i18n';
import { useScreenInsets } from '@/lib/insets';
import { row } from '@/lib/rtl';
import { fonts, shadow } from '@/lib/theme';
import type { PageCanvasHandle } from '@/notebook/contracts/canvas';
import type { NotebookSession } from '@/notebook/core/session/types';
import { detectDirection, flipDirection, type TranslateDirection, type TranslateLang } from '@/notebook/core/translate/text';
import { nbColors, nbRadius } from '@/notebook/theme';
import { CircleButton, PHYSICAL_ORIGIN, physicalSides, useWidthClass } from '@/notebook/ui';
import { showToast } from '@/notebook/ui/toast';

import { addTranslationToPage, viewTarget } from './placeTranslation';
import { languageState, translateText, TranslateError, translateErrorText, type LanguageState } from './translator';
import { closeTranslate, useTranslateUi } from './translateStore';

/** Pause after typing before the text is translated (ms). */
export const TYPE_PAUSE_MS = 600;
/** Longest text the panel takes (characters). */
export const TRANSLATE_MAX_INPUT = 5000;
/** Tablet window width. */
export const TRANSLATE_WINDOW_WIDTH = 380;

const PAD = 14;
const GAP = 10;
const HEADER_H = 34;
const EDGE = 8;

export interface TranslatePanelProps {
  session: NotebookSession;
  getCanvas: () => PageCanvasHandle | null;
}

function langName(l: TranslateLang): string {
  return l === 'ar' ? tr('العربية', 'Arabic') : tr('الإنجليزية', 'English');
}

type Result =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; text: string; dir: TranslateDirection }
  | { kind: 'error'; message: string };

// ===== body (shared by the window and the sheet)

function TranslateBody({ session, getCanvas, inputMaxH, resultMaxH }: TranslatePanelProps & { inputMaxH: number; resultMaxH: number }) {
  const ui = useTranslateUi();
  const [input, setInput] = useState(ui.text);
  const [manual, setManual] = useState<TranslateDirection | null>(null);
  const [result, setResult] = useState<Result>({ kind: 'idle' });
  const [langs, setLangs] = useState<LanguageState>('ready');
  const [adding, setAdding] = useState(false);
  /** Bumped by «إعادة المحاولة» to run the same request again. */
  const [attempt, setAttempt] = useState(0);
  /** The request whose result may still be shown (a newer one aborts it). */
  const job = useRef<{ aborted: boolean } | null>(null);
  /** Translate the next input change at once (a request from a selection), not after the pause. */
  const now = useRef(ui.text.trim().length > 0);
  const seq = useRef(ui.seq);

  // A new request (selection, or the header after a close): refill and translate at once.
  useEffect(() => {
    if (ui.seq === seq.current) return;
    seq.current = ui.seq;
    setManual(null);
    now.current = ui.text.trim().length > 0;
    setInput(ui.text);
  }, [ui.seq, ui.text]);

  const text = input.trim();
  const dir = useMemo(() => manual ?? detectDirection(text), [manual, text]);

  // Whether the first use of this pair still downloads the languages.
  useEffect(() => {
    let live = true;
    void languageState(dir).then((s) => {
      if (live) setLangs(s);
    });
    return () => {
      live = false;
    };
  }, [dir]);

  useEffect(() => {
    if (job.current) job.current.aborted = true;
    job.current = null;
    // Empty text shows the idle hint (see `shown`): nothing to run.
    if (!text) return;
    const mine = { aborted: false };
    const run = () => {
      job.current = mine;
      setResult({ kind: 'loading' });
      translateText(text, dir, mine).then(
        (out) => {
          if (mine.aborted) return;
          setResult({ kind: 'done', text: out, dir });
          // The languages are there now (the first use downloaded them).
          setLangs('ready');
        },
        (e) => {
          if (mine.aborted) return;
          setResult({ kind: 'error', message: e instanceof TranslateError ? e.message : translateErrorText('failed') });
        },
      );
    };
    const delay = now.current ? 0 : TYPE_PAUSE_MS;
    now.current = false;
    const t = setTimeout(run, delay);
    return () => {
      clearTimeout(t);
      mine.aborted = true;
    };
  }, [text, dir, attempt]);

  const retry = () => {
    now.current = true;
    setAttempt((a) => a + 1);
  };

  const onChange = (v: string) => {
    setInput(v);
    if (!v.trim()) setManual(null);
  };

  const onCopy = async () => {
    if (!text || result.kind !== 'done' || !result.text) return;
    try {
      await Clipboard.setStringAsync(result.text);
      showToast({ text: tr('نُسخت الترجمة', 'Translation copied'), tone: 'ok', durationMs: 2000 });
    } catch {
      showToast({ text: tr('تعذّر النسخ', 'Could not copy'), tone: 'warn' });
    }
  };

  const onAdd = async () => {
    if (!text || result.kind !== 'done' || !result.text || adding) return;
    const target = ui.origin ?? viewTarget(getCanvas(), session);
    if (!target) return;
    setAdding(true);
    try {
      const id = await addTranslationToPage(session, target, result.text, ui.origin?.size);
      if (id) showToast({ text: tr('أُضيفت الترجمة إلى الصفحة', 'Translation added to the page'), tone: 'ok', durationMs: 2500 });
    } catch {
      showToast({ text: tr('تعذّرت إضافة الترجمة', 'Could not add the translation'), tone: 'warn' });
    } finally {
      setAdding(false);
    }
  };

  const srcRtl = dir.source === 'ar';
  const outRtl = dir.target === 'ar';
  const shown: Result = text ? result : { kind: 'idle' };
  const done = shown.kind === 'done' && shown.text.length > 0;

  return (
    <View style={{ gap: GAP }}>
      <Pressable
        onPress={() => setManual(flipDirection(dir))}
        accessibilityRole="button"
        accessibilityLabel={tr(`من ${langName(dir.source)} إلى ${langName(dir.target)}`, `From ${langName(dir.source)} to ${langName(dir.target)}`)}
        accessibilityHint={tr('يعكس اتجاه الترجمة', 'Swaps the direction')}
        style={({ pressed }) => [styles.dirChip, { flexDirection: row }, pressed && styles.pressed]}>
        <AppText size={14} weight="semibold" color={nbColors.accentDark}>
          {langName(dir.source)}
        </AppText>
        <Icon name="swap" size={16} color={nbColors.accentDark} />
        <AppText size={14} weight="semibold" color={nbColors.accentDark}>
          {langName(dir.target)}
        </AppText>
      </Pressable>

      <TextInput
        value={input}
        onChangeText={onChange}
        multiline
        maxLength={TRANSLATE_MAX_INPUT}
        placeholder={tr('اكتب نصاً أو الصقه هنا', 'Type or paste text here')}
        placeholderTextColor={nbColors.placeholder}
        accessibilityLabel={tr('النص المراد ترجمته', 'Text to translate')}
        textAlignVertical="top"
        style={[styles.input, { maxHeight: inputMaxH, textAlign: srcRtl ? 'right' : 'left', writingDirection: srcRtl ? 'rtl' : 'ltr' }]}
      />

      <View style={[styles.result, { maxHeight: resultMaxH }]}>
        {shown.kind === 'loading' ? (
          <View style={[styles.status, { flexDirection: row }]}>
            <ActivityIndicator size="small" color={nbColors.accent} />
            <AppText size={14} color={nbColors.muted}>
              {tr('جارٍ الترجمة…', 'Translating…')}
            </AppText>
          </View>
        ) : shown.kind === 'error' ? (
          <View style={{ gap: 8 }}>
            <AppText size={14} color={nbColors.danger}>
              {shown.message}
            </AppText>
            <Pressable onPress={retry} accessibilityRole="button" style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
              <AppText size={14} weight="semibold" color={nbColors.accentDark}>
                {tr('إعادة المحاولة', 'Try again')}
              </AppText>
            </Pressable>
          </View>
        ) : done && shown.kind === 'done' ? (
          <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
            <AppText
              size={16}
              selectable
              style={{ textAlign: outRtl ? 'right' : 'left', writingDirection: outRtl ? 'rtl' : 'ltr', lineHeight: 26 }}>
              {shown.text}
            </AppText>
          </ScrollView>
        ) : (
          <AppText size={14} color={nbColors.placeholder}>
            {tr('تظهر الترجمة هنا', 'The translation shows here')}
          </AppText>
        )}
      </View>

      {langs === 'download' && shown.kind !== 'done' ? (
        <View style={[styles.note, { flexDirection: row }]}>
          <Icon name="download" size={16} color={nbColors.muted} />
          <AppText size={12} color={nbColors.muted} style={{ flex: 1 }}>
            {tr(
              'أول ترجمة تنزّل اللغتين على جهازك مرة واحدة، ثم تعمل الترجمة دون إنترنت.',
              'The first translation downloads the two languages to your device once; after that it works offline.',
            )}
          </AppText>
        </View>
      ) : null}

      <View style={[styles.actions, { flexDirection: row }]}>
        <ActionButton icon="copy" label={tr('نسخ', 'Copy')} onPress={onCopy} disabled={!done} />
        {session.readOnly ? null : (
          <ActionButton icon="plus" label={tr('إضافة إلى الصفحة', 'Add to page')} onPress={onAdd} disabled={!done || adding} primary />
        )}
      </View>
    </View>
  );
}

function ActionButton({ icon, label, onPress, disabled, primary }: { icon: 'copy' | 'plus'; label: string; onPress: () => void; disabled?: boolean; primary?: boolean }) {
  const fg = primary ? nbColors.white : nbColors.accentDark;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.action,
        { flexDirection: row },
        primary ? styles.actionPrimary : styles.actionSoft,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <Icon name={icon} size={17} color={fg} />
      <AppText size={14} weight="semibold" color={fg}>
        {label}
      </AppText>
    </Pressable>
  );
}

function Header({ onClose }: { onClose: () => void }) {
  return (
    <View style={[styles.header, { flexDirection: row }]}>
      <Icon name="translate" size={20} color={nbColors.accent} />
      <AppText size={17} weight="bold" numberOfLines={1} style={styles.title}>
        {tr('ترجمة', 'Translate')}
      </AppText>
      <CircleButton icon="x" label={tr('إغلاق الترجمة', 'Close translation')} onPress={onClose} tone="muted" size={HEADER_H} iconSize={16} />
    </View>
  );
}

function Handle() {
  return (
    <View style={styles.handleRow}>
      <View style={styles.handle} />
    </View>
  );
}

// ===== tablet window

const clampTo = (v: number, lo: number, hi: number): number => {
  'worklet';
  return Math.max(lo, Math.min(Math.max(lo, hi), v));
};

/** The window's spot while the app runs (physical, from the editor's top-left); null: the default. */
let savedSpot: { x: number; y: number } | null = null;

function TranslateWindow(props: TranslatePanelProps) {
  const [bounds, setBounds] = useState<{ w: number; h: number } | null>(null);
  const [panelH, setPanelH] = useState(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const maxX = useSharedValue(0);
  const maxY = useSharedValue(0);

  useEffect(() => {
    if (!bounds) return;
    const mx = bounds.w - TRANSLATE_WINDOW_WIDTH - EDGE;
    const my = bounds.h - Math.min(panelH, bounds.h) - EDGE;
    maxX.set(mx);
    maxY.set(my);
    // Default: under the header, at the end of the reading side (physical left in Arabic: the
    // writing hand of most students is on the right, and the calculator floats on the left).
    const spot = savedSpot ?? { x: 24, y: 120 };
    x.set(clampTo(spot.x, EDGE, mx));
    y.set(clampTo(spot.y, EDGE, my));
  }, [bounds, panelH, maxX, maxY, x, y]);

  const save = useCallback((nx: number, ny: number) => {
    savedSpot = { x: Math.round(nx), y: Math.round(ny) };
  }, []);

  const pan = usePanGesture({
    minDistance: 4,
    onBegin: () => {
      'worklet';
      sx.set(x.get());
      sy.set(y.get());
    },
    onUpdate: (e) => {
      'worklet';
      x.set(clampTo(sx.get() + e.translationX, EDGE, maxX.get()));
      y.set(clampTo(sy.get() + e.translationY, EDGE, maxY.get()));
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(save, x.get(), y.get());
    },
  });

  const place = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }] }));
  const maxH = bounds ? bounds.h - 2 * EDGE : 600;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBounds((p) => (p && p.w === width && p.h === height ? p : { w: width, h: height }));
      }}>
      {bounds ? (
        <Animated.View style={[styles.floatPlace, PHYSICAL_ORIGIN, { width: TRANSLATE_WINDOW_WIDTH }, place]} pointerEvents="box-none">
          <View
            style={[styles.window, shadow, { maxHeight: maxH, padding: PAD, gap: GAP }]}
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              setPanelH((p) => (p === h ? p : h));
            }}>
            <GestureDetector gesture={pan}>
              <View collapsable={false} style={{ gap: 6 }} accessibilityHint={tr('اسحب من الأعلى لنقلها', 'Drag from the top to move it')}>
                <Handle />
                <Header onClose={closeTranslate} />
              </View>
            </GestureDetector>
            <TranslateBody {...props} inputMaxH={140} resultMaxH={Math.max(120, Math.min(320, maxH - 330))} />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

// ===== phone sheet

/** Height of the on-screen keyboard (0 while it is down). */
function useKeyboardHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setH(Math.max(0, e.endCoordinates.height)));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return h;
}

function TranslateSheet(props: TranslatePanelProps) {
  const insets = useScreenInsets();
  const kb = useKeyboardHeight();
  const side = Math.max(insets.left, insets.right);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View
        style={[
          styles.sheet,
          shadow,
          physicalSides(0, 0),
          { bottom: kb, paddingBottom: (kb > 0 ? 0 : insets.bottom) + PAD, paddingTop: PAD, paddingHorizontal: PAD + side, gap: GAP },
        ]}>
        <Handle />
        <Header onClose={closeTranslate} />
        <TranslateBody {...props} inputMaxH={kb > 0 ? 72 : 96} resultMaxH={kb > 0 ? 110 : 170} />
      </View>
    </View>
  );
}

export function TranslatePanel(props: TranslatePanelProps) {
  const compact = useWidthClass() === 'compact';
  return compact ? <TranslateSheet {...props} /> : <TranslateWindow {...props} />;
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', gap: 8, height: HEADER_H },
  title: { flex: 1 },
  handleRow: { alignItems: 'center' },
  handle: { width: 44, height: 5, borderRadius: 3, backgroundColor: nbColors.borderStrong },
  dirChip: {
    alignSelf: 'center',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: nbRadius.pill,
    backgroundColor: nbColors.accentTint,
  },
  input: {
    minHeight: 64,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: nbColors.text,
    backgroundColor: nbColors.inputBg,
    borderWidth: 1,
    borderColor: nbColors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
  },
  result: {
    minHeight: 64,
    backgroundColor: nbColors.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  status: { alignItems: 'center', gap: 8 },
  retry: { alignSelf: 'flex-start', paddingVertical: 4 },
  note: { alignItems: 'center', gap: 6 },
  actions: { gap: 8 },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 12 },
  actionPrimary: { backgroundColor: nbColors.accent },
  actionSoft: { backgroundColor: nbColors.accentTint },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.45 },
  floatPlace: { position: 'absolute', top: 0 },
  window: { backgroundColor: nbColors.surface, borderRadius: nbRadius.bar },
  sheet: {
    position: 'absolute',
    bottom: 0,
    maxHeight: '80%',
    backgroundColor: nbColors.surface,
    borderTopLeftRadius: nbRadius.bar,
    borderTopRightRadius: nbRadius.bar,
  },
});
