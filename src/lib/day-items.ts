import type { SQLiteDatabase } from 'expo-sqlite';
import { deleteEvent, isMissedWorkout, routineIdOf, WORKOUT_TAG } from '@/calendar';
import { fmtTime } from '@/lib/dates';
import type { KeyTone } from '@/lib/theme';
import { mealLabel } from '@/lib/nutrition';
import type { DayEvent, PlannedMeal } from '@/lib/use-day-data';
import { deleteWithUndo } from '@/lib/undo';
import { deleteTask, type Task } from '@/tasks';
import { supplementSub } from '@/lib/supplement-text';
import type { DueSupplement } from '@/supplements';

/** What an item is, for its symbol on the Day rail. */
export type DayKind = 'meal' | 'workout' | 'homework' | 'study' | 'task' | 'event' | 'supplement';

export type DayItem = {
  key: string;
  kind: DayKind;
  start: Date | null; // null = all-day
  end: Date | null;
  title: string;
  sub: string;
  own: boolean; // planned in this app → black key
  missed?: boolean; // a planned gym slot that's over with no workout that day: not struck through like a done item
  editable: boolean; // false for read-only calendars (school, subscriptions)
  event?: DayEvent['event'];
  task?: Task;
  meal?: PlannedMeal; // planned food: tap to confirm it was eaten
  supplement?: DueSupplement; // tap or tick to take it
};

/** Events + time-blocked tasks of one day, in time order (all-day first). */
export function dayItems(events: DayEvent[], blockTasks: Task[], meals: PlannedMeal[] = [], day = new Date(), supplements: DueSupplement[] = []): DayItem[] {
  const items: DayItem[] = [
    ...events.map((e) => {
      const s = new Date(e.event.startDate);
      const en = new Date(e.event.endDate);
      const missed = isMissedWorkout(e.event, events.map((x) => x.event), new Date());
      return {
        missed,
        key: `e${e.event.id}${e.event.startDate}`,
        kind: (routineIdOf(e.event.notes) || e.event.notes?.includes(WORKOUT_TAG) ? 'workout' : 'event') as DayKind,
        start: e.event.allDay ? null : s,
        end: e.event.allDay ? null : en,
        title: e.event.title,
        sub: [
          missed ? 'Missed' : null,
          e.event.allDay ? 'All day' : `${fmtTime(s)}–${fmtTime(en)}`,
          e.event.location,
        ]
          .filter(Boolean)
          .join(' · '),
        own: e.own,
        editable: e.editable,
        event: e.event,
      };
    }),
    ...blockTasks.map((t) => {
      const s = new Date(t.start!);
      return {
        key: `t${t.id}`,
        kind: (t.source === 'webuntis' ? 'homework' : t.source === 'study' ? 'study' : 'task') as DayKind,
        start: s,
        end: new Date(s.getTime() + t.duration_min * 60000),
        title: t.title,
        sub: `${t.source === 'webuntis' ? 'Homework' : t.source === 'study' ? 'Study' : 'Task'} · ${t.duration_min} min`,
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
        kind: 'meal' as DayKind,
        start: s,
        end: new Date(s.getTime() + 30 * 60000),
        title: mealLabel(m.meal),
        // a timed meal with no food yet shows what to aim for
        sub: m.aim ? `Aim ${Math.round(m.aim.kcal)} kcal · ${Math.round(m.aim.protein)} g protein` : `Planned · ${m.items.map((i) => i.name.split(' · ')[0]).join(', ')} · ${Math.round(m.kcal)} kcal`,
        own: true,
        editable: false,
        meal: m,
      };
    }),
    // after meals at the same time (the sort is stable)
    ...supplements.map((s) => ({
      key: `s${s.id}`,
      kind: 'supplement' as DayKind,
      start: new Date(s.at),
      end: new Date(s.at + 15 * 60000),
      title: s.name,
      sub: `Supplement · ${supplementSub(s)}`,
      own: true,
      editable: false,
      supplement: s,
    })),
  ];
  return items.sort((a, b) => (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0));
}

/** Orange marks the one thing that matters now: the item in progress, else the next one. */
export function toneOf(item: DayItem, focus: DayItem | undefined): KeyTone {
  if (item === focus) return 'orange';
  return item.own ? 'black' : 'light';
}

export function focusItem(items: DayItem[], now: Date) {
  return items.find((i) => i.start && i.end && i.end > now && !i.task?.done && !i.supplement?.log);
}

/** Swipe-delete with a few seconds to undo. Keys match the list keys, so the item hides at once. */
export function deleteItem(db: SQLiteDatabase, item: DayItem) {
  if (item.event) return deleteWithUndo(item.key, item.title, () => deleteEvent(db, item.event!));
  if (item.task) return deleteWithUndo(item.key, item.title, () => deleteTask(db, item.task!));
}
