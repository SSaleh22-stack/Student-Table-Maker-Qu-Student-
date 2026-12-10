/**
 * useRecording(): the recorder singleton, re-rendering the caller whenever its snapshot changes
 * (state, elapsed seconds, recording, notebook, title). The returned object is always the same
 * recorder; read its fields at render time.
 *
 * useRecordingLive(notebookId): whether that notebook's record control is the red pill (recording,
 * paused or stopping); re-renders only when that answer changes, not every second.
 */
import { useCallback, useSyncExternalStore } from 'react';

import type { RecordingController, RecordingSnapshot, UseRecording } from '@/notebook/contracts/audio';
import type { Id } from '@/notebook/core/model';

import { recorder } from './recorder';

const getSnapshot = (): RecordingSnapshot => recorder.getSnapshot();

export const useRecording: UseRecording = (): RecordingController => {
  useSyncExternalStore(recorder.subscribe, getSnapshot, getSnapshot);
  return recorder;
};

/** The recorder's snapshot itself (a new object on every change), for memo dependencies. */
export function useRecordingSnapshot(): RecordingSnapshot {
  return useSyncExternalStore(recorder.subscribe, getSnapshot, getSnapshot);
}

/** RecordButton's 'live' states: the red pill with the timer, pause and stop. */
export function isLiveRecording(s: RecordingSnapshot, notebookId: Id | null): boolean {
  if (!notebookId || s.notebookId !== notebookId) return false;
  return s.state === 'recording' || s.state === 'paused' || s.state === 'pausedByLeave' || s.state === 'stopping';
}

export function useRecordingLive(notebookId: Id | null): boolean {
  const get = useCallback(() => isLiveRecording(recorder.getSnapshot(), notebookId), [notebookId]);
  return useSyncExternalStore(recorder.subscribe, get, get);
}
