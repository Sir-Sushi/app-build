import type { SQLiteDatabase } from 'expo-sqlite';
import { addMinutes, fmtTime, fromYmd, ymd } from '@/lib/dates';
import { nextDue, type Repeat } from '@/lib/repeat';
import { cancelNotification, scheduleAt } from '@/notifications';

export type Task = {
  id: number;
  title: string;
  notes: string | null;
  due: string | null; // YYYY-MM-DD, NULL = inbox
  start: string | null; // ISO, set = time-blocked
  duration_min: number;
  repeat: Repeat;
  remind_min: number | null;
  notification_id: string | null;
  done: number;
  done_at: string | null;
  source: string;
  auto: number | null; // NULL = the scheduler may place it, 1 = it placed it, 0 = pinned by hand
  priority: number | null; // 1 high … 3 low (AI estimate)
  ai_min: number | null; // AI's duration estimate
  deadline: string | null; // ISO; homework hand-in / exam day: never planned after it
};

export type TaskInput = Pick<Task, 'title' | 'notes' | 'due' | 'start' | 'duration_min' | 'repeat' | 'remind_min'>;

const COLS = 'id, title, notes, due, start, duration_min, repeat, remind_min, notification_id, done, done_at, source, auto, priority, ai_min, deadline';

export const getTask = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<Task>(`SELECT ${COLS} FROM tasks WHERE id = ?`, id);

/** Open tasks due on or before `day`, plus tasks completed that day. With `inbox`, also open tasks without a date. */
export const tasksForDay = (db: SQLiteDatabase, day: string, inbox = false) =>
  db.getAllAsync<Task>(
    `SELECT ${COLS} FROM tasks
     WHERE (done = 0 AND (due <= ? OR (? AND due IS NULL))) OR (done = 1 AND substr(done_at, 1, 10) = ?)
     ORDER BY done, start IS NULL, start, due IS NULL, due, id`,
    day,
    inbox ? 1 : 0,
    day,
  );

/** Time-blocked tasks for each day of a range (the Calendar's week/month dots). To-dos without a time (homework included)
 * aren't on the Calendar day, so they don't make a dot. */
export const taskDaysBetween = (db: SQLiteDatabase, from: string, to: string) =>
  db.getAllAsync<{ due: string; n: number }>(
    'SELECT due, COUNT(*) n FROM tasks WHERE done = 0 AND start IS NOT NULL AND due BETWEEN ? AND ? GROUP BY due',
    from,
    to,
  );

export const openTasks = (db: SQLiteDatabase) =>
  db.getAllAsync<Task>(`SELECT ${COLS} FROM tasks WHERE done = 0 ORDER BY due IS NULL, due, start IS NULL, start, id`);

/** Done tasks still worth seeing: due today or later (no due date: done today). Past ones drop off the list. */
export const recentDone = (db: SQLiteDatabase, today: string) =>
  db.getAllAsync<Task>(`SELECT ${COLS} FROM tasks WHERE done = 1 AND COALESCE(due, substr(done_at, 1, 10)) >= ? ORDER BY done_at DESC LIMIT 30`, today);

export async function saveTask(db: SQLiteDatabase, input: TaskInput, id?: number) {
  // a time you give it pins the task; without one the scheduler may place it
  const args = [input.title, input.notes, input.due, input.start, input.duration_min, input.repeat, input.remind_min, input.start ? 0 : null];
  if (id) {
    await db.runAsync(
      'UPDATE tasks SET title=?, notes=?, due=?, start=?, duration_min=?, repeat=?, remind_min=?, auto=? WHERE id=?',
      ...args,
      id,
    );
  } else {
    id = (
      await db.runAsync(
        'INSERT INTO tasks (title, notes, due, start, duration_min, repeat, remind_min, auto) VALUES (?,?,?,?,?,?,?,?)',
        ...args,
      )
    ).lastInsertRowId;
  }
  await rescheduleReminder(db, id);
  return id;
}

/** Moves a time-blocked task (drag on the timeline). Moved by hand = pinned; the scheduler passes `auto` = 1. */
export async function moveTask(db: SQLiteDatabase, id: number, start: Date | null, durationMin: number, auto: 0 | 1 | null = 0) {
  await db.runAsync('UPDATE tasks SET start=?, due=COALESCE(?, due), duration_min=?, auto=? WHERE id=?', start?.toISOString() ?? null, start ? ymd(start) : null, durationMin, auto, id);
  await rescheduleReminder(db, id);
}

/** Ticks or unticks a task. Returns the id of the next copy when completing a repeating task made one. */
export async function setDone(db: SQLiteDatabase, task: Task, done: boolean): Promise<number | null> {
  await db.runAsync('UPDATE tasks SET done=?, done_at=? WHERE id=?', done ? 1 : 0, done ? new Date().toISOString() : null, task.id);
  await rescheduleReminder(db, task.id);
  // Completing a repeating task creates the next one (once: the old one stops repeating).
  if (done && task.repeat !== 'none') {
    const due = nextDue(task.due ?? ymd(new Date()), task.repeat);
    let start: string | null = null;
    if (task.start) {
      const s = new Date(task.start);
      const d = fromYmd(due);
      d.setHours(s.getHours(), s.getMinutes());
      start = d.toISOString();
    }
    await db.runAsync("UPDATE tasks SET repeat='none' WHERE id=?", task.id);
    return saveTask(db, { ...task, due, start });
  }
  return null;
}

/** Puts a task back exactly as it was (undo of a move or a tick), including who placed it. */
export async function restoreTask(db: SQLiteDatabase, t: Task) {
  await db.runAsync(
    'UPDATE tasks SET title=?, notes=?, due=?, start=?, duration_min=?, repeat=?, remind_min=?, done=?, done_at=?, auto=? WHERE id=?',
    t.title, t.notes, t.due, t.start, t.duration_min, t.repeat, t.remind_min, t.done, t.done_at, t.auto, t.id,
  );
  await rescheduleReminder(db, t.id);
}

export async function deleteTask(db: SQLiteDatabase, task: Task) {
  await cancelNotification(task.notification_id);
  await db.runAsync('DELETE FROM tasks WHERE id=?', task.id);
}

/** Todoist-style "Reschedule": all overdue open tasks to today (time blocks become untimed). */
export async function moveOverdueToToday(db: SQLiteDatabase) {
  const today = ymd(new Date());
  const ids = await db.getAllAsync<{ id: number }>('SELECT id FROM tasks WHERE done=0 AND due < ?', today);
  await db.runAsync('UPDATE tasks SET due=?, start=NULL, auto=NULL WHERE done=0 AND due < ?', today, today);
  for (const { id } of ids) await rescheduleReminder(db, id);
}

async function rescheduleReminder(db: SQLiteDatabase, id: number) {
  const t = await getTask(db, id);
  if (!t) return;
  await cancelNotification(t.notification_id);
  let notifId: string | null = null;
  if (!t.done && t.remind_min != null && (t.start || t.due)) {
    const base = t.start ? new Date(t.start) : fromYmd(t.due!);
    if (!t.start) base.setHours(9, 0, 0, 0); // untimed tasks remind at 09:00
    const body = t.start ? `${fmtTime(new Date(t.start))}${t.notes ? ` · ${t.notes}` : ''}` : (t.notes ?? 'Due today');
    notifId = await scheduleAt(addMinutes(base, -t.remind_min), t.title, body);
  }
  await db.runAsync('UPDATE tasks SET notification_id=? WHERE id=?', notifId, id);
}
