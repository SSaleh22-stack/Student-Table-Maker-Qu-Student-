/**
 * A class's start or end time, picked on the same hour / minute / AM-PM wheels as a task's time
 * (components/tasks/TimePickerSheet), in a bottom sheet.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { fromHHmm, partsToHHmm, TimeWheels, wheelMinutes, type TimeParts } from '@/components/tasks/TimePickerSheet';
import { tr } from '@/lib/i18n';

export function ClassTimeSheet({
  visible,
  title,
  value,
  initial,
  onClose,
  onDone,
}: {
  visible: boolean;
  title: string;
  /** The time already set, 'HH:mm' (24h) */
  value?: string;
  /** Where the wheels start when nothing is set yet */
  initial: string;
  onClose: () => void;
  onDone: (time: string) => void;
}) {
  return (
    <PickerSheet visible={visible} title={title} onClose={onClose}>
      {/* Mounted only while the sheet is open, so the wheels start from the current value each time. */}
      <TimeBody
        start={value || initial}
        onDone={(time) => {
          onDone(time);
          onClose();
        }}
      />
    </PickerSheet>
  );
}

function TimeBody({ start, onDone }: { start: string; onDone: (time: string) => void }) {
  const [parts, setParts] = useState<TimeParts>(() => fromHHmm(start));
  // Steps of 5, plus the minute already set (a portal time such as 9:40 is on the grid anyway).
  const [minutes] = useState(() => wheelMinutes(fromHHmm(start).minute));
  return (
    <View style={{ gap: 14 }}>
      <TimeWheels parts={parts} minutes={minutes} onChange={(patch) => setParts((p) => ({ ...p, ...patch }))} />
      <Button label={tr('تم', 'Done')} onPress={() => onDone(partsToHHmm(parts))} />
    </View>
  );
}
