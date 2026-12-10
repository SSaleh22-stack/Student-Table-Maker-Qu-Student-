/**
 * The background check: every few hours (when iOS / Android allow it) the phone looks at
 * Blackboard while the app is closed.
 *
 * Only the app writes the tasks (store/Tasks.tsx). When the app is running in this same JS
 * runtime, the check hands its items to it (`setLiveApply`). When it is not, the check works out
 * from the saved tasks which items are new, schedules their reminders under the ids the app will
 * give them, notifies the student, and remembers them as announced. The app adds the tasks
 * themselves the next time it opens (components/BlackboardSync.tsx).
 *
 * expo-task-manager and expo-background-task are loaded with require() inside try: an app build
 * made before they were added has no native side for them, and must still start.
 */
import { Platform } from 'react-native';

import { blackboardEnabled } from '@/lib/features';
import { notifyNewTasks, syncTaskReminder } from '@/lib/reminders';
import { readPersistedTasks } from '@/store/Tasks';

import { collectFound } from './collect';
import { mergeFound, type FoundItem } from './merge.ts';
import { readAnnounced, writeAnnounced } from './state';

export const BLACKBOARD_TASK = 'qu-student-blackboard-check';
/** Minutes; the system decides when it really runs (often less often, overnight on iPhone). */
const INTERVAL_MIN = 180;

type TaskManagerModule = typeof import('expo-task-manager');
type BackgroundTaskModule = typeof import('expo-background-task');

let modules: { tm: TaskManagerModule; bt: BackgroundTaskModule } | null | undefined;

const load = () => {
  if (modules !== undefined) return modules;
  modules = null;
  if (Platform.OS === 'web') return modules;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const tm = require('expo-task-manager') as TaskManagerModule;
    const bt = require('expo-background-task') as BackgroundTaskModule;
    /* eslint-enable @typescript-eslint/no-require-imports */
    modules = { tm, bt };
  } catch {
    modules = null;
  }
  return modules;
};

/** The running app's tasks store, when there is one in this runtime. */
let liveApply: ((items: readonly FoundItem[]) => void) | null = null;
export const setLiveApply = (fn: ((items: readonly FoundItem[]) => void) | null) => {
  liveApply = fn;
};

/** The app is not running: announce what is new, without writing the tasks. */
async function announce(items: readonly FoundItem[]): Promise<void> {
  const saved = await readPersistedTasks();
  if (!saved) return;
  const r = mergeFound(saved.tasks, saved.links, items, Date.now());
  const announced = await readAnnounced();
  const known = new Set(announced);
  const fresh = r.added.filter((t) => !known.has(t.id));
  for (const t of [...fresh, ...r.updated]) await syncTaskReminder(t);
  if (fresh.length) {
    await notifyNewTasks(fresh);
    await writeAnnounced([...announced, ...fresh.map((t) => t.id)]);
  }
}

/** One background run. Never throws. */
export async function runBackgroundCheck(): Promise<boolean> {
  // Not released in this build (lib/features.ts). The app turns the check off when it next opens.
  if (!blackboardEnabled()) return true;
  try {
    const { items, connected } = await collectFound(Date.now(), { background: true });
    if (!connected) return true;
    if (liveApply) liveApply(items);
    else await announce(items);
    return true;
  } catch {
    return false;
  }
}

/** Defines the task. Must run when the JS bundle loads (root layout), before any screen. */
export function defineBlackboardTask(): void {
  const m = load();
  if (!m) return;
  try {
    if (m.tm.isTaskDefined(BLACKBOARD_TASK)) return;
    m.tm.defineTask(BLACKBOARD_TASK, async () => {
      const ok = await runBackgroundCheck();
      return ok ? m.bt.BackgroundTaskResult.Success : m.bt.BackgroundTaskResult.Failed;
    });
  } catch {
    // Not available here (Expo Go on Android, web): the check still runs when the app opens.
  }
}

/** Turns the background check on while a source is connected, off when none is. */
export async function setBackgroundCheck(on: boolean): Promise<void> {
  const m = load();
  if (!m) return;
  try {
    const registered = await m.tm.isTaskRegisteredAsync(BLACKBOARD_TASK);
    if (on && !registered) {
      if ((await m.bt.getStatusAsync()) !== m.bt.BackgroundTaskStatus.Available) return;
      await m.bt.registerTaskAsync(BLACKBOARD_TASK, { minimumInterval: INTERVAL_MIN });
    } else if (!on && registered) {
      await m.bt.unregisterTaskAsync(BLACKBOARD_TASK);
    }
  } catch {
    // The foreground check still works.
  }
}
