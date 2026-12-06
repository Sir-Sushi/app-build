import type { SQLiteDatabase } from 'expo-sqlite';
import { deleteEvent } from '@/calendar';
import { fmtTime } from '@/lib/dates';
import type { KeyTone } from '@/lib/theme';
import { mealLabel } from '@/lib/nutrition';
import type { DayEvent, PlannedMeal } from '@/lib/use-day-data';
import { deleteWithUndo } from '@/lib/undo';
import { deleteTask, type Task } from '@/tasks';

export type DayItem = {
  key: string;
  start: Date | null; // null = all-day
  end: Date | null;
  title: string;
  sub: string;
  own: boolean; // planned in this app → black key
  editable: boolean; // false for read-only calendars (school, subscriptions)
  event?: DayEvent['event'];
  task?: Task;
  meal?: PlannedMeal; // planned food: tap to confirm it was eaten
};

/** Events + time-blocked tasks of one day, in time order (all-day first). */
export function dayItems(events: DayEvent[], blockTasks: Task[], meals: PlannedMeal[] = [], day = new Date()): DayItem[] {
  const items: DayItem[] = [
    ...events.map((e) => {
      const s = new Date(e.event.startDate);
      const en = new Date(e.event.endDate);
      return {
        key: `e${e.event.id}${e.event.startDate}`,
        start: e.event.allDay ? null : s,
        end: e.event.allDay ? null : en,
        title: e.event.title,
        sub: [e.event.allDay ? 'All day' : `${fmtTime(s)}–${fmtTime(en)}`, e.event.location].filter(Boolean).join(' · '),
        own: e.own,
        editable: e.editable,
        event: e.event,
      };
    }),
    ...blockTasks.map((t) => {
      const s = new Date(t.start!);
      return {
        key: `t${t.id}`,
        start: s,
        end: new Date(s.getTime() + t.duration_min * 60000),
        title: t.title,
        sub: `Task · ${t.duration_min} min`,
        own: true,
        editable: true,
        task: t,
      };
    }),
    ...meals.map((m) => {
      const [h, min] = m.time.split(':').map(Number);
      const s = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, min);
      return {
        key: `m${m.meal}`,
        start: s,
        end: new Date(s.getTime() + 30 * 60000),
        title: mealLabel(m.meal),
        sub: `Planned · ${m.items.map((i) => i.name.split(' · ')[0]).join(', ')} · ${Math.round(m.kcal)} kcal`,
        own: true,
        editable: false,
        meal: m,
      };
    }),
  ];
  return items.sort((a, b) => (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0));
}

/** Orange marks the one thing that matters now: the item in progress, else the next one. */
export function toneOf(item: DayItem, focus: DayItem | undefined): KeyTone {
  if (item === focus) return 'orange';
  return item.own ? 'black' : 'light';
}

export function focusItem(items: DayItem[], now: Date) {
  return items.find((i) => i.start && i.end && i.end > now && !i.task?.done);
}

/** Swipe-delete with a few seconds to undo. Keys match the list keys, so the item hides at once. */
export function deleteItem(db: SQLiteDatabase, item: DayItem) {
  if (item.event) return deleteWithUndo(item.key, item.title, () => deleteEvent(item.event!));
  if (item.task) return deleteWithUndo(item.key, item.title, () => deleteTask(db, item.task!));
}
