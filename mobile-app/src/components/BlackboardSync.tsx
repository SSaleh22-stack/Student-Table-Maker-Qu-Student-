/**
 * Keeps the tasks in step with Blackboard while the app is open (lib/blackboard). Mounted once in
 * the root layout; renders nothing.
 *
 * - Checks when the app starts, when it comes back to the foreground (at most every few minutes),
 *   and when a screen asks (the Blackboard screen's "check now").
 * - Items are added through the tasks store, which saves them and schedules their reminders.
 * - While mounted it is the "live" target of the background check, so a check that runs while the
 *   app is only in the background adds the tasks right away.
 * - The background check is turned on while a source is connected.
 */
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { setBackgroundCheck, setLiveApply } from '@/lib/blackboard/background';
import { collectFound } from '@/lib/blackboard/collect';
import type { FoundItem } from '@/lib/blackboard/merge';
import { live, onSyncRequest, readAnnounced, readStatus, writeAnnounced } from '@/lib/blackboard/state';
import { blackboardEnabled } from '@/lib/features';
import { cancelTaskReminder } from '@/lib/reminders';
import { useAppData } from '@/store/AppData';
import { useTasks } from '@/store/Tasks';

/** A return to the foreground checks again only after this long. */
const MIN_GAP_MS = 5 * 60 * 1000;

export function BlackboardSync() {
  if (Platform.OS === 'web') return null;
  if (!blackboardEnabled()) return <TurnOff />;
  return <Sync />;
}

/**
 * Blackboard is not released in this build (lib/features.ts): nothing is checked, and a background
 * check that an earlier test build turned on is turned off. The saved link and sign-in are kept for
 * when it is released.
 */
function TurnOff() {
  useEffect(() => {
    void setBackgroundCheck(false);
  }, []);
  return null;
}

function Sync() {
  const { ready } = useAppData();
  // `saved`: nothing is merged into a list that could not be read (it would be saved over it).
  const { saved, applyFound } = useTasks();
  const apply = useRef(applyFound);
  useEffect(() => {
    apply.current = applyFound;
  });

  useEffect(() => {
    if (!ready || !saved) return;
    let alive = true;
    let running = false;
    let lastRun = 0;

    const take = async (items: readonly FoundItem[]) => {
      const { added, tasks } = apply.current(items);
      // Tasks the background check announced (and gave a reminder) that did not end up in the list.
      const announced = await readAnnounced();
      if (announced.length) {
        const kept = new Set(tasks.map((t) => t.id));
        for (const id of announced) if (!kept.has(id)) void cancelTaskReminder(id);
        await writeAnnounced([]);
      }
      // Announced ones were already told about in a notification; the rest get the in-app message.
      const told = new Set(announced);
      const titles = added.filter((t) => !told.has(t.id)).map((t) => t.title);
      if (titles.length) live.set({ justAdded: { titles, at: Date.now() } });
    };

    const run = async (force: boolean) => {
      if (running || (!force && Date.now() - lastRun < MIN_GAP_MS)) return;
      running = true;
      lastRun = Date.now();
      live.set({ running: true });
      try {
        const { items, connected } = await collectFound();
        if (!alive) return;
        await setBackgroundCheck(connected);
        if (connected) await take(items);
      } catch {
        // A failed check changes nothing; the next one tries again.
      } finally {
        running = false;
        live.set({ running: false });
      }
    };

    setLiveApply((items) => void take(items));
    readStatus().then((status) => live.set({ status }));
    void run(true);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void run(false);
    });
    const off = onSyncRequest(() => void run(true));
    return () => {
      alive = false;
      setLiveApply(null);
      sub.remove();
      off();
    };
  }, [ready, saved]);

  return null;
}
