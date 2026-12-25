// Supplements: what you take, when (tied to the day's plan: meals, the gym slot, bedtime) and whether you took it. Ticking a supplement
// with a linked food (a protein powder) logs that food as eaten, so totals, the display rings and the meal planner all see it.
import type { SQLiteDatabase } from 'expo-sqlite';
import { listVisibleEvents, ROUTINE_TAG } from '@/calendar';
import { getSetting, setSetting } from '@/db';
import { deleteLog, getFood, logFood, mealSlots, plannedMeals, saveCustomFood } from '@/food';
import { addDays, fromYmd, startOfDay, ymd } from '@/lib/dates';
import { anchorTime, dueOnDay, fmtDose, reminderGroups, streak, type DayPlan, type Timing } from '@/lib/supplement-time';
import { changedWithUndo, deleteWithUndo } from '@/lib/undo';
import { cancelNotification, scheduleAt } from '@/notifications';
import { runScheduler } from '@/scheduler';

export type Supplement = {
  id: number;
  name: string;
  dose: number;
  unit: string;
  anchor: string;
  time: string | null;
  days: number;
  food_id: number | null;
  grams: number | null;
  position: number;
  active: number;
  created: string;
};
export type SupplementLog = { id: number; supplement_id: number; date: string; taken_at: string; food_log_id: number | null };
/** A supplement due on a date, with its time, and its log if taken. `kcal`/`protein` per dose when it counts in macros. */
export type DueSupplement = Supplement & Timing & { date: string; log: SupplementLog | null; kcal: number | null; protein: number | null };
export type SupplementInput = Omit<Supplement, 'id' | 'position' | 'created'>;

const BEDTIME_KEY = 'bedtime';
const NOTIF_KEY = 'supplement_notifications'; // ids of the scheduled reminders, cancelled on every resync
export const getBedtime = (db: SQLiteDatabase) => getSetting(db, BEDTIME_KEY, '22:30');
export const setBedtime = (db: SQLiteDatabase, hm: string) => setSetting(db, BEDTIME_KEY, hm);

const listeners = new Set<() => void>();
/** Called after a supplement or a tick changed, so screens reload. Returns unsubscribe. */
export function onSupplementsChanged(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
const changed = () => listeners.forEach((cb) => cb());

// ---------- presets (offered, never seeded) ----------

export const PRESETS = [
  { key: 'creatine', name: 'Creatine', dose: 5, unit: 'g', anchor: 'post' },
  { key: 'protein', name: 'Protein powder', dose: 30, unit: 'g', anchor: 'post' },
  { key: 'vitamin-d', name: 'Vitamin D', dose: 2000, unit: 'IU', anchor: 'breakfast' },
  { key: 'magnesium', name: 'Magnesium', dose: 300, unit: 'mg', anchor: 'bedtime' },
  { key: 'omega-3', name: 'Omega-3', dose: 1000, unit: 'mg', anchor: 'dinner' },
] as const;

/** The generic whey food the protein preset counts with (per 100 g); made once, swappable for the real product. */
export async function genericWhey(db: SQLiteDatabase) {
  const found = await db.getFirstAsync<{ id: number }>("SELECT id FROM foods WHERE source='custom' AND name='Protein powder' AND brand='Generic whey'");
  if (found) return found.id;
  return saveCustomFood(db, { name: 'Protein powder', brand: 'Generic whey', barcode: null, serving_g: 30, kcal: 380, protein: 78, carbs: 8, fat: 6, fibre: 0, sugar: 6, salt: 0.5 });
}

// ---------- supplements ----------

export const listSupplements = (db: SQLiteDatabase) => db.getAllAsync<Supplement>('SELECT * FROM supplements ORDER BY position, id');
export const getSupplement = (db: SQLiteDatabase, id: number) => db.getFirstAsync<Supplement>('SELECT * FROM supplements WHERE id=?', id);

export async function saveSupplement(db: SQLiteDatabase, s: SupplementInput, id?: number) {
  const vals = [s.name, s.dose, s.unit, s.anchor, s.anchor === 'time' ? s.time : null, s.days, s.food_id, s.food_id ? s.grams : null, s.active] as const;
  if (id) await db.runAsync('UPDATE supplements SET name=?, dose=?, unit=?, anchor=?, time=?, days=?, food_id=?, grams=?, active=? WHERE id=?', ...vals, id);
  else
    await db.runAsync(
      'INSERT INTO supplements (name, dose, unit, anchor, time, days, food_id, grams, active, position, created) VALUES (?,?,?,?,?,?,?,?,?, (SELECT COALESCE(MAX(position),0)+1 FROM supplements), ?)',
      ...vals,
      ymd(new Date()),
    );
  changed();
  await syncSupplementReminders(db);
}

/** Deletes it with its ticks; foods it logged stay in the diary (they were eaten). */
export async function deleteSupplement(db: SQLiteDatabase, id: number) {
  await db.runAsync('DELETE FROM supplements WHERE id=?', id);
  changed();
  await syncSupplementReminders(db);
}

// ---------- timing ----------

/** The gym on `date`: a finished workout first, else a planned gym event; null on a rest day. */
export async function gymOn(db: SQLiteDatabase, date: string) {
  const day = fromYmd(date);
  const w = await db.getFirstAsync<{ start: string; end: string }>(
    'SELECT start, end FROM workouts WHERE end IS NOT NULL AND start >= ? AND start < ? ORDER BY start',
    day.toISOString(),
    addDays(day, 1).toISOString(),
  );
  if (w) return { start: new Date(w.start).getTime(), end: new Date(w.end).getTime() };
  const events = await listVisibleEvents(db, day, addDays(day, 1)).catch(() => []);
  const e = events.find((x) => !x.event.allDay && x.event.notes?.includes(ROUTINE_TAG));
  return e ? { start: new Date(e.event.startDate).getTime(), end: new Date(e.event.endDate).getTime() } : null;
}

/** The day's plan for anchors: the scheduler's meal times (past ones kept), meals planned by hand, the gym slot and bedtime. */
export async function dayPlan(db: SQLiteDatabase, date: string): Promise<DayPlan> {
  const [slots, planned, gym, bedtime] = await Promise.all([mealSlots(db, date), plannedMeals(db, date), gymOn(db, date), getBedtime(db)]);
  const meals: Record<string, string> = {};
  for (const s of slots) meals[s.meal] = s.time;
  for (const p of planned) meals[p.meal] ??= p.time;
  return { meals, gym, bedtime };
}

/** Active supplements due on `date` (days of the week, not before they were added), each with its time and tick, in time order. */
export async function dueOn(db: SQLiteDatabase, date: string): Promise<DueSupplement[]> {
  const day = fromYmd(date);
  const [all, logs] = await Promise.all([
    db.getAllAsync<Supplement & { kcal: number | null; protein: number | null }>(
      'SELECT s.*, f.kcal * s.grams / 100 AS kcal, f.protein * s.grams / 100 AS protein FROM supplements s LEFT JOIN foods f ON f.id = s.food_id WHERE s.active = 1 AND s.created <= ? ORDER BY s.position, s.id',
      date,
    ),
    db.getAllAsync<SupplementLog>('SELECT * FROM supplement_logs WHERE date=?', date),
  ]);
  const due = all.filter((s) => dueOnDay(s.days, day));
  if (!due.length) return [];
  const plan = await dayPlan(db, date);
  return due
    .map((s) => ({ ...s, ...anchorTime(s.anchor, s.time, day, plan), date, log: logs.find((l) => l.supplement_id === s.id) ?? null }))
    .sort((a, b) => a.at - b.at || a.position - b.position);
}

// ---------- ticking ----------

/** Ticks it for its date; a linked food is logged as eaten in the meal it's taken with. `takenAt` restores an undone untick. */
export async function tick(db: SQLiteDatabase, s: DueSupplement, takenAt = new Date().toISOString()) {
  let foodLogId: number | null = null;
  await db.withTransactionAsync(async () => {
    const food = s.food_id ? await getFood(db, s.food_id) : null;
    if (food && s.grams) foodLogId = (await logFood(db, food, s.grams, s.date, s.meal)).lastInsertRowId;
    await db.runAsync('INSERT OR REPLACE INTO supplement_logs (supplement_id, date, taken_at, food_log_id) VALUES (?,?,?,?)', s.id, s.date, takenAt, foodLogId);
  });
  await afterTick(db, foodLogId != null);
}

/** Unticks it and removes the food it logged. */
export async function untick(db: SQLiteDatabase, s: DueSupplement) {
  const log = await db.getFirstAsync<SupplementLog>('SELECT * FROM supplement_logs WHERE supplement_id=? AND date=?', s.id, s.date);
  if (!log) return;
  await db.withTransactionAsync(async () => {
    if (log.food_log_id) await deleteLog(db, log.food_log_id);
    await db.runAsync('DELETE FROM supplement_logs WHERE id=?', log.id);
  });
  await afterTick(db, !!log.food_log_id);
}

async function afterTick(db: SQLiteDatabase, food: boolean) {
  changed();
  // macros changed: the meal planner re-portions the rest of the day (and resyncs reminders when it's done)
  if (food) runScheduler(db);
  else await syncSupplementReminders(db);
}

/** Ticks or unticks it behind the shared Undo toast (Food and the Day rail do the same). */
export async function setTaken(db: SQLiteDatabase, s: DueSupplement, taken: boolean) {
  if (s.date !== ymd(new Date())) return; // only today's: a day that's over stays as it was (no backfilling)
  if (taken) {
    await tick(db, s);
    await changedWithUndo(`Took ${s.name}`, () => untick(db, s));
  } else {
    const at = s.log?.taken_at;
    await untick(db, s);
    await changedWithUndo(`Unticked ${s.name}`, () => tick(db, s, at));
  }
}

/** Deletes it after the Undo window; lists hide `s<id>` at once. */
export const deleteSupplementWithUndo = (db: SQLiteDatabase, s: Pick<Supplement, 'id' | 'name'>) => deleteWithUndo(`s${s.id}`, s.name, () => deleteSupplement(db, s.id));

// ---------- streak ----------

/** Days in a row with everything due taken (looks back up to a year). */
export async function supplementStreak(db: SQLiteDatabase) {
  const today = startOfDay(new Date());
  const from = ymd(addDays(today, -365));
  const [all, logs] = await Promise.all([
    db.getAllAsync<Supplement>('SELECT * FROM supplements WHERE active = 1'),
    db.getAllAsync<{ supplement_id: number; date: string }>('SELECT supplement_id, date FROM supplement_logs WHERE date >= ?', from),
  ]);
  if (!all.length) return 0;
  const taken = new Set(logs.map((l) => `${l.supplement_id}|${l.date}`));
  const first = all.reduce((m, s) => (s.created < m ? s.created : m), all[0].created);
  const days = [];
  for (let d = today; ymd(d) >= first && ymd(d) >= from; d = addDays(d, -1)) {
    const date = ymd(d);
    const due = all.filter((s) => s.created <= date && dueOnDay(s.days, d));
    days.push({ due: due.length, taken: due.filter((s) => taken.has(`${s.id}|${date}`)).length });
  }
  return streak(days);
}

// ---------- reminders ----------

let syncing: Promise<void> | null = null;
/**
 * Today's and tomorrow's reminders, rebuilt from the plan: the old ones are cancelled, then one local notification per time that
 * lists everything due and not ticked. Runs after every scheduler run and supplement change. Single-flight; never throws.
 */
export function syncSupplementReminders(db: SQLiteDatabase) {
  syncing ??= resync(db)
    .catch((e) => console.log(`[supplements] reminders skipped: ${String(e)}`))
    .finally(() => {
      syncing = null;
    });
  return syncing;
}

async function resync(db: SQLiteDatabase) {
  const old = await getSetting<string[]>(db, NOTIF_KEY, []);
  await Promise.all(old.map((id) => cancelNotification(id).catch(() => {})));
  const today = new Date();
  const due = [...(await dueOn(db, ymd(today))), ...(await dueOn(db, ymd(addDays(today, 1))))];
  const groups = reminderGroups(due.map((s) => ({ at: s.at, anchor: s.restDay ? (s.meal === 'lunch' ? 'lunch' : 'dinner') : s.anchor, name: s.name, dose: fmtDose(s.dose, s.unit), taken: !!s.log })));
  const ids: string[] = [];
  for (const g of groups) {
    const id = await scheduleAt(new Date(g.at), g.title, g.body).catch(() => null); // past times and missing permission schedule nothing
    if (id) ids.push(id);
  }
  await setSetting(db, NOTIF_KEY, ids);
}
