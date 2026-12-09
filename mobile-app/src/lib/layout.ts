import { useWindowDimensions, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Screens at least this wide on their short side are tablets (iPad), held either way up. */
export const TABLET_MIN = 600;

/** True on a tablet-sized screen, so pages can use bigger cards and text there. */
export const useIsTablet = () => {
  const { width, height } = useWindowDimensions();
  return Math.min(width, height) >= TABLET_MIN;
};

/**
 * Side padding for a scroll screen's content: a column at most `max` wide (its padding included),
 * centred, with at least `pad` on each side. For a screen inside a SafeAreaView with the left and
 * right edges.
 *
 * Use it on a ScrollView's contentContainerStyle instead of `maxWidth` with `alignSelf: 'center'`.
 * In the native right-to-left build, iOS mirrors the scroll view and its content separately, and the
 * content is only as wide as its far edge, so a narrower content container that is centred is drawn
 * against the screen's right edge, and scrollTo moves it sideways. Padding keeps the content as wide
 * as the scroll view, which lines up the same way in both directions.
 */
export const useColumnPadding = (max: number, pad: number) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const room = width - insets.left - insets.right;
  return { paddingHorizontal: pad + Math.max(0, Math.floor((room - max) / 2)) };
};

/**
 * How KeyboardAvoidingView keeps a form above the keyboard, on iOS and Android alike: with Android's
 * edge-to-edge layout the window no longer shrinks for the keyboard, so the view has to make room itself.
 */
export const KEYBOARD_BEHAVIOR = Platform.OS === 'web' ? undefined : ('padding' as const);
