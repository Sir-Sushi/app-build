import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { listVisibleEvents } from '@/calendar';
import { addDays, startOfDay, ymd } from '@/lib/dates';
import { onDeleteCommitted, useUndo } from '@/lib/undo';
import { plannedMeals } from '@/food';
import { onScheduled } from '@/scheduler';
import { dueOn, onSupplementsChanged, type DueSupplement } from '@/supplements';
import { tasksForDay, type Task } from '@/tasks';
import { lessonsForDay, onUntisSynced, type Lesson } from '@/webuntis';

export type DayEvent = Awaited<ReturnType<typeof listVisibleEvents>>[number];
export type PlannedMeal = Awaited<ReturnType<typeof plannedMeals>>[number];

/** Keys shared by lists and the undo store. */
export const eventKey = (e: DayEvent['event']) => `e${e.id}${e.startDate}`;
export const taskKey = (t: Task) => `t${t.id}`;

/** Events + tasks of one day. Reloads when the screen gains focus and when `reload()` is called. */
export function useDayData(day: Date) {
  const db = useSQLiteContext();
  const [events, setEvents] = useState<DayEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [meals, setMeals] = useState<PlannedMeal[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [supplements, setSupplements] = useState<DueSupplement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const key = ymd(day);
  const { hidden } = useUndo();

  const reload = useCallback(async () => {
    const start = startOfDay(day);
    try {
      const [ev, ts, ms, ls] = await Promise.all([
        listVisibleEvents(db, start, addDays(start, 1)).catch((e) => {
          setError(`Calendar: ${String(e)}`);
          return [];
        }),
        tasksForDay(db, key, key === ymd(new Date())), // today also lists tasks without a date
        plannedMeals(db, key),
        lessonsForDay(db, key),
      ]);
      setSupplements(await dueOn(db, key).catch(() => []));
      setEvents(ev);
      setTasks(ts);
      setMeals(ms);
      setLessons(ls);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key]);

  // a delete really happened (undo window over): reload
  useEffect(() => onDeleteCommitted(reload), [reload]);
  useEffect(() => onUntisSynced(reload), [reload]);
  useEffect(() => onScheduled(reload), [reload]);
  useEffect(() => onSupplementsChanged(reload), [reload]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return {
    events: events.filter((e) => !hidden.has(eventKey(e.event))),
    tasks: tasks.filter((t) => !hidden.has(taskKey(t))),
    meals,
    supplements: supplements.filter((s) => !hidden.has(`s${s.id}`)),
    lessons,
    error,
    loading,
    reload,
  };
}
