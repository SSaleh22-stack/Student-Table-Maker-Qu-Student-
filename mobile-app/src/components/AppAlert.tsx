/**
 * appAlert(title, message, buttons): the app's confirm/notice dialog, with Alert.alert's arguments.
 *
 * Android's own AlertDialog follows the phone's language, not the app's: on a phone set to English
 * the Arabic title and text sat on the left with the buttons in English order («حذف المهمة؟»,
 * «حذف كل البيانات؟»). On Android the dialog is drawn here instead, in the app's direction. iOS keeps
 * the system alert (it centers the text, so it reads fine in both languages); the web keeps its own
 * handling at each call site.
 *
 * <AppAlertHost /> is mounted once in the root layout.
 */
import { useSyncExternalStore } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View, type AlertButton, type AlertOptions } from 'react-native';

import { AppText } from '@/components/AppText';
import { Button } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { row } from '@/lib/rtl';
import { colors, shadow } from '@/lib/theme';

interface Pending {
  title: string;
  message?: string;
  buttons: AlertButton[];
  options?: AlertOptions;
}

let current: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => current;

/** Same arguments as Alert.alert. With no buttons it shows one «حسناً». */
export function appAlert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  if (Platform.OS !== 'android') {
    Alert.alert(title, message, buttons, options);
    return;
  }
  current = { title, message, buttons: buttons?.length ? buttons : [{ text: tr('حسناً', 'OK') }], options };
  emit();
}

const close = (then?: () => void) => {
  current = null;
  emit();
  then?.();
};

export function AppAlertHost() {
  const pending = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { width } = useWindowDimensions();
  if (Platform.OS !== 'android') return null;
  const buttons = pending?.buttons ?? [];
  const cancel = buttons.find((b) => b.style === 'cancel');
  // Back or a tap outside: like Android's dialog, only when it may be cancelled (onDismiss, else the
  // cancel button's action).
  const dismissible = !!pending && (pending.options?.cancelable ?? !!cancel);
  const dismiss = () => {
    const after = pending?.options?.onDismiss ?? cancel?.onPress;
    close(after ? () => after() : undefined);
  };
  // Cancel first (the reading start), the actions after it, like the app's other dialogs. Three or
  // more buttons stack, so long labels («حذف كل شيء») fit on a phone.
  const ordered = [...(cancel ? [cancel] : []), ...buttons.filter((b) => b !== cancel)];
  const stacked = ordered.length > 2;
  return (
    <Modal
      visible={!!pending}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (dismissible) dismiss();
      }}
      statusBarTranslucent
      navigationBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={dismissible ? dismiss : undefined}
          accessibilityRole="button"
          accessibilityLabel={tr('إغلاق', 'Close')}
        />
        {pending ? (
          <View accessibilityViewIsModal style={[styles.card, shadow, { width: Math.min(420, width - 40) }]}>
            <AppText size={18} weight="bold" accessibilityRole="header">
              {pending.title}
            </AppText>
            {pending.message ? (
              <AppText size={14.5} color={colors.muted} style={styles.message}>
                {pending.message}
              </AppText>
            ) : null}
            <View style={[styles.actions, stacked ? styles.stack : { flexDirection: row }]}>
              {(stacked ? [...ordered].reverse() : ordered).map((b, i) => (
                <Button
                  key={`${i}-${b.text}`}
                  label={b.text ?? ''}
                  variant={b.style === 'destructive' ? 'danger' : b.style === 'cancel' ? 'outline' : 'primary'}
                  onPress={() => close(b.onPress ? () => b.onPress?.() : undefined)}
                  style={stacked ? undefined : styles.flex}
                />
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15, 23, 42, 0.45)' },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 20, gap: 6 },
  message: { lineHeight: 22 },
  actions: { marginTop: 14, gap: 10 },
  stack: { flexDirection: 'column' },
  flex: { flex: 1 },
});
