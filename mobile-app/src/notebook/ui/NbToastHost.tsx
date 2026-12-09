/**
 * Shows the notebook toast (ui/toast.ts) with the app's shared Toast (src/components/Toast.tsx:
 * swipe to dismiss, undo button). Mounted once, after the Stack in src/app/notebook/_layout.tsx, so it
 * sits above every notebook screen. It covers the screen with pointerEvents 'box-none', so only the
 * toast itself takes touches.
 */
import { usePathname } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Toast, type ToastData } from '@/components/Toast';

import { widthClassOf } from './layout';
import { hideToastKey, useToast } from './toast';

/** Widest a toast gets on a tablet, so the message stays readable. */
const MAX_TOAST_WIDTH = 560;
/**
 * Header room the library screens keep for the back button and title (start side)... A folder's
 * title and subtitle ("PHYS101 · لا توجد مذكرات · مجلد من جدولك") need about 330.
 */
const HEADER_TITLE_ROOM = 400;
/** ...and for the round buttons and 'مذكرة جديدة' (end side). */
const HEADER_ACTIONS_ROOM = 300;
/** Narrowest a toast may get in that header gap before it goes back to the bottom. */
const HEADER_TOAST_MIN = 360;

/** The library, a folder and recently deleted: card grids, where a bottom toast covers card names. */
const isCardScreen = (path: string) =>
  path === '/notebook' || path.startsWith('/notebook/section') || path.startsWith('/notebook/deleted');

export function NbToastHost() {
  const entry = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const path = usePathname();

  // The auto-hide timer lives in toast.ts (it runs even while no host is mounted).

  if (!entry) return null;

  const inset = widthClassOf(width) === 'compact' ? 16 : Math.max(24, Math.round((width - MAX_TOAST_WIDTH) / 2));
  const data: ToastData = {
    id: entry.showId,
    text: entry.text,
    detail: entry.detail,
    tone: entry.tone === 'warn' ? 'warn' : 'ok',
    undo: entry.onAction,
    actionLabel: entry.actionLabel,
  };
  const atTop = entry.position === 'top';

  // On a tablet's card screens the toast sits in the empty middle of the header, between the title
  // and the buttons, so it never hides a card's name. Phones (no room there) keep it at the bottom.
  const inHeader =
    !atTop &&
    widthClassOf(width) !== 'compact' &&
    isCardScreen(path) &&
    width - HEADER_TITLE_ROOM - HEADER_ACTIONS_ROOM >= HEADER_TOAST_MIN;
  if (inHeader) {
    return (
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Toast
          toast={data}
          inset={HEADER_ACTIONS_ROOM}
          startInset={HEADER_TITLE_ROOM}
          position="top"
          onDismiss={() => hideToastKey(entry.key)}
        />
      </View>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, atTop ? null : { bottom: insets.bottom + entry.bottomOffset }]}>
      <Toast toast={data} inset={inset} position={entry.position} onDismiss={() => hideToastKey(entry.key)} />
    </View>
  );
}
