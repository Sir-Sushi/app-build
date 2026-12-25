// Keeps the planned meals in step with what was really eaten: the rest of the day is portioned again right after food is logged,
// changed or deleted, on any screen, and when the app is opened (a meal nobody logged is made up for by the ones after it).
// The full scheduler does this too, but only after the WebUntis, Gmail and Gemini requests of an app open.
import { addDatabaseChangeListener, type SQLiteDatabase } from 'expo-sqlite';
import { AppState } from 'react-native';
import { addDays, startOfDay, ymd } from '@/lib/dates';
import { planMeals } from '@/meal-plan';
import { scheduleChanged } from '@/scheduler';
import { gymOn, syncSupplementReminders } from '@/supplements';
import { lessonsBetween } from '@/webuntis';

const nextDays = () => {
  const today = startOfDay(new Date());
  return [today, addDays(today, 1)];
};

/** What was eaten or planned by hand today and tomorrow, as text to compare. The planner's own foods are left out, so its writes
 * don't start it again. */
async function eatenKey(db: SQLiteDatabase) {
  const rows = await db.getAllAsync(
    'SELECT id, date, meal, planned, time, kcal, protein, carbs, fat FROM food_logs WHERE date IN (?,?) AND NOT (planned = 1 AND IFNULL(auto, 0) = 1) ORDER BY id',
    ...nextDays().map(ymd),
  );
  return JSON.stringify(rows);
}

async function replan(db: SQLiteDatabase) {
  const days = nextDays();
  const [lessons, ...gym] = await Promise.all([lessonsBetween(db, ymd(days[0]), ymd(days[1])), ...days.map((d) => gymOn(db, ymd(d)))]);
  const school = (d: Date) =>
    lessons.filter((l) => l.start.slice(0, 10) === ymd(d) && l.state !== 'cancelled').map((l) => ({ start: new Date(l.start).getTime(), end: new Date(l.end).getTime() }));
  if (!(await planMeals(db, days, school, (d) => gym[days.indexOf(d)], Date.now()))) return;
  scheduleChanged();
  await syncSupplementReminders(db); // they follow the meals' times
}

/** Starts watching; returns stop. */
export function watchMeals(db: SQLiteDatabase) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = '';
  const update = async (opened: boolean) => {
    try {
      const key = await eatenKey(db);
      if (key === last && !opened) return;
      last = key;
      await replan(db);
    } catch (e) {
      last = ''; // try again on the next change
      console.log(`[meals] ${String(e)}`);
    }
  };
  update(true);
  const data = addDatabaseChangeListener((e) => {
    if (e.tableName !== 'food_logs') return;
    clearTimeout(timer);
    timer = setTimeout(() => update(false), 300); // a meal writes many rows
  });
  const app = AppState.addEventListener('change', (s) => {
    if (s === 'active') update(true);
  });
  return () => {
    clearTimeout(timer);
    data.remove();
    app.remove();
  };
}
