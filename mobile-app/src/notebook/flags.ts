/**
 * Notebook (المذكرات) feature flags.
 *
 * The notebook is in beta: the Home cell (and its announcement slide) stays hidden in store builds
 * until NOTEBOOK_HOME_FLAG is set to true and a new native build ships. Development builds always
 * show it. The web app never shows it, because the notebook needs native modules (NB-2).
 */
import { Platform } from 'react-native';

/** Turn on to show the notebook on Home in store builds (needs a native build, not an OTA update). */
export const NOTEBOOK_HOME_FLAG = true;

/** Use the contingent native ink-input module (P22N) instead of gesture-handler for drawing. */
export const USE_NATIVE_INK_INPUT = false;

/** The notebook runs only in the iOS and Android apps. */
export const notebookSupported: boolean = Platform.OS !== 'web';

/** Whether Home shows the notebook cell and the notebook announcement slide. */
export function showNotebookOnHome(): boolean {
  return notebookSupported && (NOTEBOOK_HOME_FLAG || __DEV__);
}

/**
 * The laser pointer («ليزر») in the editor toolbar (canvas/laser.tsx). Off: no laser button in store
 * builds and over-the-air updates; development builds always show it. JavaScript only, so an update can
 * ship it to older builds too. Released with the update of 22 December 2026.
 */
export const NOTEBOOK_LASER_FLAG = true;

export function laserEnabled(): boolean {
  return NOTEBOOK_LASER_FLAG || __DEV__;
}

/**
 * Translation («ترجمة»): the header button and its panel, and «ترجمة» on selected text boxes and PDF
 * text (src/notebook/translate). Off: hidden in store builds and updates; development builds show it.
 * It also needs the QuTranslate native module (a store build from December 2026 on): without it the
 * button stays hidden whatever this flag says (translate/translator.ts translationAvailable).
 */
export const NOTEBOOK_TRANSLATE_FLAG = false;

export function translateFlagOn(): boolean {
  return NOTEBOOK_TRANSLATE_FLAG || __DEV__;
}
