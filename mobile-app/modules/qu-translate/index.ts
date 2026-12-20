/**
 * The local Expo module `QuTranslate`: on-device translation for the notebook.
 * - iOS: ios/QuTranslateModule.swift, Apple's Translation framework (iOS 18 and newer).
 * - Android: net.qustudent.translate.QuTranslateModule, Google ML Kit translation.
 *
 * `QuTranslateNative` is null on web, in Expo Go and in builds made before the module was added, so
 * importing this file never throws. App code goes through src/notebook/translate/translator.ts.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** 'installed': ready offline; 'supported': the one-time language download is still ahead. */
export type NativeTranslateStatus = 'installed' | 'supported' | 'unsupported';

/** Rejection codes (error.code). */
export const TRANSLATE_ERROR_CODES = [
  'ERR_TRANSLATE_UNSUPPORTED',
  'ERR_TRANSLATE_CANCELLED',
  'ERR_TRANSLATE_DOWNLOAD',
  'ERR_TRANSLATE_FAILED',
  'ERR_TRANSLATE_HOST',
] as const;

export interface QuTranslateNativeModule {
  /** Sync. iOS: 18 or newer. Android: always. */
  isSupported(): boolean;
  /** source and target are BCP 47 language codes ('en', 'ar'). */
  status(source: string, target: string): Promise<NativeTranslateStatus>;
  translate(text: string, source: string, target: string): Promise<string>;
}

export const QuTranslateNative: QuTranslateNativeModule | null =
  Platform.OS === 'ios' || Platform.OS === 'android' ? requireOptionalNativeModule<QuTranslateNativeModule>('QuTranslate') : null;
