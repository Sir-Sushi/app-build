import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { listVisibleEvents } from '@/calendar';
import { DatePickerStrip } from '@/components/date-picker-strip';
import { createAt, DayView } from '@/components/day-view';
import { HeaderButton } from '@/components/header-button';
import { useTabHere } from '@/components/jarvis-screen-key';
import { PaperTitle } from '@/components/section-head';
import { addDays, monthGrid, sameDay, startOfDay, ymd } from '@/lib/dates';
import { taskDaysBetween } from '@/tasks';

export default function CalendarScreen() {
  const db = useSQLiteContext();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [month, setMonth] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);

  useTabHere('calendar', { date: ymd(day) });

  // Opening the tab starts on the week strip and the day; pull the strip down (or tap its handle) for the month.
  useFocusEffect(useCallback(() => setMonth(false), []));

  // Dots for every day in the visible month grid (covers the week strip too).
  const gridKey = ymd(monthGrid(day)[0]);
  useFocusEffect(
    useCallback(() => {
      const grid = monthGrid(day);
      const from = grid[0];
      Promise.all([listVisibleEvents(db, from, addDays(grid[41], 1)).catch(() => []), taskDaysBetween(db, ymd(from), ymd(grid[41]))]).then(([ev, td]) => {
        const s = new Set(td.map((t) => t.due));
        ev.forEach(({ event }) => {
          // multi-day events mark each day they cover
          for (let d = startOfDay(new Date(event.startDate)); d < new Date(event.endDate); d = addDays(d, 1)) s.add(ymd(d));
        });
        setBusy(s);
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, gridKey, version]),
  );

  const isToday = sameDay(day, new Date());
  return (
    <DayView
      key={`${ymd(day)}-${version}`}
      day={day}
      header={
        <>
          <PaperTitle
            title={isToday ? 'Today' : day.toLocaleDateString([], { weekday: 'long' })}
            left={day.toLocaleDateString([], { day: 'numeric', month: 'long' })}
            actions={
              <>
                <HeaderButton icon="calendar.badge.checkmark" label="Choose calendars" onPress={() => router.push('/calendars')} />
                <HeaderButton icon="plus" label="Add" filled onPress={() => createAt(new Date(new Date(day).setHours(9)), () => setVersion((v) => v + 1))} />
              </>
            }
          />
          <DatePickerStrip
            selected={day}
            month={month}
            busyDays={busy}
            onToggleMonth={() => setMonth(!month)}
            onSelect={(d, tapped) => {
              setDay(startOfDay(d));
              if (tapped) setMonth(false);
            }}
            onToday={() => setDay(startOfDay(new Date()))}
          />
        </>
      }
    />
  );
}
