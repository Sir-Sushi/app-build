// Keeps the home and lock screen widgets in step with the app: hands iOS a timeline of what to show until the end of tomorrow after
// anything changes, and logs the water tapped on a widget while the app was closed. What each entry says: src/lib/widget-data.ts.
import { Directory, File } from 'expo-file-system';
import { addDatabaseChangeListener, type SQLiteDatabase } from 'expo-sqlite';
import { AppState } from 'react-native';
import { listVisibleEvents, ROUTINE_TAG, routineIdOf } from '@/calendar';
import { dayLogs, getTargets, getWaterGoal, plannedMeals, waterOn } from '@/food';
import { activeWorkout } from '@/gym';
import { addDays, startOfDay, ymd } from '@/lib/dates';
import { dayItems, type DayItem } from '@/lib/day-items';
import { sum } from '@/lib/nutrition';
import { supplementSub } from '@/lib/supplement-text';
import { onDeleteCommitted } from '@/lib/undo';
import { parseTap, widgetTimeline, type WidgetDay, type WidgetEntry, type WidgetInput, type WidgetItem } from '@/lib/widget-data';
import { onScheduled } from '@/scheduler';
import { dueOn } from '@/supplements';
import { tasksForDay } from '@/tasks';
import { lessonsForDay, onUntisSynced } from '@/webuntis';

// builds without the widgets must not crash
let shared: string | null = null; // the folder the app and the widgets share
let send: ((entries: WidgetEntry[]) => void) | null = null;
try {
  /* eslint-disable @typescript-eslint/no-require-imports */
  shared = require('expo-widgets').widgetsDirectory ?? null;
  send = (require('@/planner-widgets') as typeof import('@/planner-widgets')).sendTimeline;
  /* eslint-enable @typescript-eslint/no-require-imports */
} catch {}

const link = (path: string) => `aioplanner://${path}`;

/** Where a tap on an item leads, and its second line. */
function widgetItem(i: DayItem, day: string): Pick<WidgetItem, 'sub' | 'url' | 'done'> {
  if (i.meal) return { sub: `${Math.round(i.meal.kcal)} kcal`, url: link(`${i.meal.items.length ? 'food-confirm' : 'food-add'}?date=${day}&meal=${i.meal.meal}`) };
  if (i.task) return { sub: `${i.task.duration_min} min`, url: link(`task?id=${i.task.id}`), done: !!i.task.done };
  if (i.supplement) return { sub: supplementSub(i.supplement), url: link('food'), done: !!i.supplement.log };
  if (i.kind === 'workout') return { url: link('gym') };
  return { sub: i.event?.location || undefined, url: link('calendar') };
}

/** One day from the same places Today reads. */
async function loadDay(db: SQLiteDatabase, start: Date): Promise<WidgetDay> {
  const day = ymd(start);
  const end = addDays(start, 1);
  const [events, tasks, meals, lessons, supplements, water, logs, trained] = await Promise.all([
    listVisibleEvents(db, start, end).catch(() => []), // no calendar access
    tasksForDay(db, day),
    plannedMeals(db, day),
    lessonsForDay(db, day),
    dueOn(db, day).catch(() => []),
    waterOn(db, day),
    dayLogs(db, day),
    db.getFirstAsync('SELECT 1 FROM workouts WHERE end IS NOT NULL AND start >= ? AND start < ?', start.toISOString(), end.toISOString()),
  ]);
  const items = dayItems(events, tasks.filter((t) => t.start && t.due === day), meals, start, supplements);
  const planned = trained ? undefined : events.find((e) => e.event.notes?.includes(ROUTINE_TAG) && ymd(new Date(e.event.startDate)) === day);
  const routineId = routineIdOf(planned?.event.notes);
  const eaten = sum(logs.filter((l) => !l.planned));
  return {
    day,
    start: start.getTime(),
    items: [
      ...items.flatMap((i): WidgetItem[] => (i.start && i.end ? [{ kind: i.kind, title: i.title, start: i.start.getTime(), end: i.end.getTime(), ...widgetItem(i, day) }] : [])),
      ...lessons
        .filter((l) => l.state !== 'cancelled')
        .map((l): WidgetItem => ({ kind: 'lesson', title: l.subject, sub: l.room, start: new Date(l.start).getTime(), end: new Date(l.end).getTime(), url: link('school-week') })),
    ],
    water,
    eaten: { kcal: eaten.kcal, protein: eaten.protein },
    meals: items.flatMap((i) => (i.meal && i.start ? [{ meal: i.meal.meal, at: i.start.getTime() }] : [])),
    gym: planned && routineId ? { title: planned.event.title, routineId } : null,
  };
}

async function loadInput(db: SQLiteDatabase): Promise<WidgetInput> {
  const now = new Date();
  const today = startOfDay(now);
  const [a, b, tasks, waterGoal, targets, running] = await Promise.all([loadDay(db, today), loadDay(db, addDays(today, 1)), tasksForDay(db, ymd(today), true), getWaterGoal(db), getTargets(db), activeWorkout(db)]);
  return {
    now: now.getTime(),
    days: [a, b],
    end: addDays(today, 2).getTime(),
    open: tasks.filter((t) => !t.done && !(t.start && t.due === ymd(today))).length, // as Today's LEDs count them
    waterGoal,
    targets,
    running: running ? { name: running.name, start: new Date(running.start).getTime() } : null,
  };
}

// ---------- water taps ----------

const tapListeners = new Set<() => void>();
/** Called after water tapped on a widget was logged, so the Food tab reloads. Returns unsubscribe. */
export function onWaterTaps(cb: () => void) {
  tapListeners.add(cb);
  return () => {
    tapListeners.delete(cb);
  };
}

/** Logs the glasses waiting in the shared folder, each once, on the day it was tapped. Returns how many. */
async function logWaterTaps(db: SQLiteDatabase): Promise<number> {
  if (!shared) return 0;
  const dir = new Directory(shared, 'taps');
  if (!dir.exists) return 0;
  let n = 0;
  for (const f of dir.list()) {
    const tap = f instanceof File ? parseTap(f.name, f.textSync()) : null;
    if (!tap) continue;
    await db.withTransactionAsync(async () => {
      const { changes } = await db.runAsync('INSERT OR IGNORE INTO widget_taps (id) VALUES (?)', tap.id);
      if (!changes) return;
      await db.runAsync('INSERT INTO water_logs (date, ml) VALUES (?,?)', tap.day, tap.ml);
      n++;
    });
    f.delete();
    await db.runAsync('DELETE FROM widget_taps WHERE id=?', tap.id); // the file is gone, so it can't come back
  }
  if (n) tapListeners.forEach((cb) => cb());
  return n;
}

// ---------- sending ----------

let running: Promise<void> | null = null;
let again = false;
let last = '';

/** Logs waiting taps, then sends the widgets a fresh timeline (only when something on it changed). Joins a send that's running. */
export function syncWidgets(db: SQLiteDatabase): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await logWaterTaps(db);
        const entries = widgetTimeline(await loadInput(db));
        const json = JSON.stringify(entries.map((e, i) => [i ? e.at : 0, e.props])); // the first entry's time is just "now"
        if (json !== last) {
          send?.(entries);
          last = json;
        }
        if (await logWaterTaps(db)) again = true; // tapped while we were busy: that send didn't have it
      } while (again);
    } catch (e) {
      console.warn('Widgets', e);
    } finally {
      running = null;
    }
  })();
  return running;
}

// everything the widgets show; the app's other tables don't matter
const TABLES = new Set(['water_logs', 'food_logs', 'tasks', 'events', 'workouts', 'supplements', 'supplement_logs', 'settings']);

/** Keeps the widgets current while the app is open: after any change to their data, and when the app opens or closes. */
export function watchWidgets(db: SQLiteDatabase) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => syncWidgets(db), 400); // a meal writes many rows
  };
  const now = () => {
    clearTimeout(timer);
    syncWidgets(db);
  };
  now();
  const data = addDatabaseChangeListener((e) => TABLES.has(e.tableName) && soon());
  // opening: glasses tapped meanwhile. Leaving: calendar edits, which no table sees
  const app = AppState.addEventListener('change', now);
  const offs = [onScheduled(soon), onUntisSynced(soon), onDeleteCommitted(soon)];
  return () => {
    clearTimeout(timer);
    data.remove();
    app.remove();
    offs.forEach((off) => off());
  };
}
