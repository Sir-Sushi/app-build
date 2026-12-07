import type { SQLiteDatabase } from 'expo-sqlite';
import { addSession, emptyRecords, kindFor, type ExerciseKind, type Records, type SetType, type SetValues } from '@/lib/lifting';

// ---------- exercises ----------

export type Exercise = {
  id: string;
  name: string;
  kind: ExerciseKind;
  equipment: string | null;
  category: string | null;
  primary_muscles: string; // JSON
  secondary_muscles: string;
  steps: string;
  images: string;
  custom: number;
  rest_sec: number | null;
};

export const IMAGE_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
export const DEFAULT_REST_SEC = 90;
export const parseList = (json: string): string[] => {
  try {
    return JSON.parse(json);
  } catch {
    return [];
  }
};

/** Migration v4: load the bundled library (free-exercise-db, public domain). */
export async function seedExercises(db: SQLiteDatabase) {
  const data: { id: string; name: string; category: string; equipment: string; primary: string[]; secondary: string[]; steps: string[]; images: string[] }[] =
    require('@/data/exercises.json');
  const stmt = await db.prepareAsync(
    'INSERT OR IGNORE INTO exercises (id, name, kind, equipment, category, primary_muscles, secondary_muscles, steps, images) VALUES (?,?,?,?,?,?,?,?,?)',
  );
  try {
    for (const x of data) {
      await stmt.executeAsync(x.id, x.name, kindFor(x.category, x.equipment), x.equipment, x.category, JSON.stringify(x.primary), JSON.stringify(x.secondary), JSON.stringify(x.steps), JSON.stringify(x.images));
    }
  } finally {
    await stmt.finalizeAsync();
  }
}

export const MUSCLES = ['chest', 'shoulders', 'triceps', 'biceps', 'forearms', 'lats', 'middle back', 'lower back', 'traps', 'abdominals', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'neck'];

/** Library search: by name words, optionally one muscle. Exercises you've used come first. */
export function searchExercises(db: SQLiteDatabase, q: string, muscle: string | null) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const where = [...words.map(() => 'lower(e.name) LIKE ?'), ...(muscle ? ['e.primary_muscles LIKE ?'] : [])];
  const args = [...words.map((w) => `%${w}%`), ...(muscle ? [`%"${muscle}"%`] : [])];
  return db.getAllAsync<Exercise & { uses: number }>(
    `SELECT e.*, (SELECT COUNT(*) FROM workout_exercises we WHERE we.exercise_id = e.id) AS uses
     FROM exercises e ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY uses DESC, e.custom DESC, e.name LIMIT 200`,
    ...args,
  );
}

export const getExercise = (db: SQLiteDatabase, id: string) => db.getFirstAsync<Exercise>('SELECT * FROM exercises WHERE id = ?', id);

export async function createExercise(db: SQLiteDatabase, name: string, kind: ExerciseKind, muscle: string | null, equipment: string | null) {
  const id = `custom_${Date.now()}`;
  await db.runAsync(
    'INSERT INTO exercises (id, name, kind, equipment, category, primary_muscles, custom) VALUES (?,?,?,?,?,?,1)',
    id,
    name,
    kind,
    equipment,
    kind === 'distance_time' ? 'cardio' : 'strength',
    JSON.stringify(muscle ? [muscle] : []),
  );
  return id;
}

export const setExerciseRest = (db: SQLiteDatabase, id: string, sec: number | null) => db.runAsync('UPDATE exercises SET rest_sec = ? WHERE id = ?', sec, id);

// ---------- routines ----------

export type TargetSet = Pick<SetValues, 'type' | 'weight' | 'reps' | 'duration_sec' | 'distance_m'>;
export type Folder = { id: number; name: string; position: number };
export type Routine = { id: number; name: string; folder_id: number | null; position: number; notes: string | null };
export type RoutineExercise = { exercise: Exercise; rest_sec: number | null; sets: TargetSet[] };

export const listFolders = (db: SQLiteDatabase) => db.getAllAsync<Folder>('SELECT * FROM routine_folders ORDER BY position, id');
export const listRoutines = (db: SQLiteDatabase) =>
  db.getAllAsync<Routine & { exercises: string | null }>(
    `SELECT r.*, (SELECT group_concat(e.name, ', ') FROM routine_exercises re JOIN exercises e ON e.id = re.exercise_id
                  WHERE re.routine_id = r.id ORDER BY re.position) AS exercises
     FROM routines r ORDER BY r.position, r.id`,
  );

export async function getRoutine(db: SQLiteDatabase, id: number) {
  const routine = await db.getFirstAsync<Routine>('SELECT * FROM routines WHERE id = ?', id);
  if (!routine) return null;
  const rows = await db.getAllAsync<Exercise & { re_rest: number | null; re_sets: string }>(
    'SELECT e.*, re.rest_sec AS re_rest, re.sets AS re_sets FROM routine_exercises re JOIN exercises e ON e.id = re.exercise_id WHERE re.routine_id = ? ORDER BY re.position',
    id,
  );
  const exercises: RoutineExercise[] = rows.map(({ re_rest, re_sets, ...exercise }) => ({ exercise, rest_sec: re_rest, sets: JSON.parse(re_sets) }));
  return { routine, exercises };
}

export async function saveRoutine(db: SQLiteDatabase, data: { id?: number; name: string; folder_id: number | null; notes: string | null; exercises: RoutineExercise[] }) {
  let id = data.id;
  await db.withTransactionAsync(async () => {
    if (id) {
      await db.runAsync('UPDATE routines SET name=?, folder_id=?, notes=? WHERE id=?', data.name, data.folder_id, data.notes, id);
      await db.runAsync('DELETE FROM routine_exercises WHERE routine_id=?', id);
    } else {
      const pos = (await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM routines'))!.n;
      id = (await db.runAsync('INSERT INTO routines (name, folder_id, notes, position) VALUES (?,?,?,?)', data.name, data.folder_id, data.notes, pos)).lastInsertRowId;
    }
    for (const [i, re] of data.exercises.entries()) {
      await db.runAsync('INSERT INTO routine_exercises (routine_id, exercise_id, position, rest_sec, sets) VALUES (?,?,?,?,?)', id!, re.exercise.id, i, re.rest_sec, JSON.stringify(re.sets));
    }
  });
  return id!;
}

export const deleteRoutine = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM routines WHERE id=?', id);
export const moveRoutine = (db: SQLiteDatabase, id: number, folderId: number | null) => db.runAsync('UPDATE routines SET folder_id=? WHERE id=?', folderId, id);
export async function createFolder(db: SQLiteDatabase, name: string) {
  const pos = (await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM routine_folders'))!.n;
  return (await db.runAsync('INSERT INTO routine_folders (name, position) VALUES (?,?)', name, pos)).lastInsertRowId;
}
export const renameFolder = (db: SQLiteDatabase, id: number, name: string) => db.runAsync('UPDATE routine_folders SET name=? WHERE id=?', name, id);
export const deleteFolder = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM routine_folders WHERE id=?', id); // routines fall back to "no folder"

// ---------- workouts ----------

export type Workout = { id: number; name: string; routine_id: number | null; start: string; end: string | null; notes: string | null; rest_until: string | null; calendar_event_id: string | null };
export type WSet = SetValues & { id: number; we_id: number; position: number; rpe: number | null; done: number; done_at: string | null };
export type WExercise = { id: number; position: number; rest_sec: number | null; notes: string | null; superset: number | null; exercise: Exercise; sets: WSet[] };

export const activeWorkout = (db: SQLiteDatabase) => db.getFirstAsync<Workout>('SELECT * FROM workouts WHERE end IS NULL ORDER BY id DESC LIMIT 1');

/** Starts a workout, empty or from a routine (targets become the sets; empty weights get last time's values). */
export async function startWorkout(db: SQLiteDatabase, routineId?: number) {
  const r = routineId ? await getRoutine(db, routineId) : null;
  let workoutId = 0;
  await db.withTransactionAsync(async () => {
    workoutId = (await db.runAsync('INSERT INTO workouts (name, routine_id, start) VALUES (?,?,?)', r?.routine.name ?? 'Workout', routineId ?? null, new Date().toISOString())).lastInsertRowId;
    for (const [i, re] of (r?.exercises ?? []).entries()) {
      const weId = (await db.runAsync('INSERT INTO workout_exercises (workout_id, exercise_id, position, rest_sec) VALUES (?,?,?,?)', workoutId, re.exercise.id, i, re.rest_sec)).lastInsertRowId;
      for (const [j, t] of re.sets.entries()) {
        // values stay empty: last time (or the routine target) shows as a grey placeholder
        await db.runAsync('INSERT INTO workout_sets (we_id, position, type) VALUES (?,?,?)', weId, j, t.type);
      }
    }
  });
  return workoutId;
}

export async function getWorkout(db: SQLiteDatabase, id: number) {
  const workout = await db.getFirstAsync<Workout>('SELECT * FROM workouts WHERE id = ?', id);
  if (!workout) return null;
  const wes = await db.getAllAsync<Exercise & { we_id: number; we_pos: number; we_rest: number | null; we_notes: string | null; we_superset: number | null }>(
    `SELECT e.*, we.id AS we_id, we.position AS we_pos, we.rest_sec AS we_rest, we.notes AS we_notes, we.superset AS we_superset
     FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id WHERE we.workout_id = ? ORDER BY we.position`,
    id,
  );
  const sets = await db.getAllAsync<WSet>(
    'SELECT ws.* FROM workout_sets ws JOIN workout_exercises we ON we.id = ws.we_id WHERE we.workout_id = ? ORDER BY ws.position',
    id,
  );
  const exercises: WExercise[] = wes.map(({ we_id, we_pos, we_rest, we_notes, we_superset, ...exercise }) => ({
    id: we_id,
    position: we_pos,
    rest_sec: we_rest,
    notes: we_notes,
    superset: we_superset,
    exercise,
    sets: sets.filter((s) => s.we_id === we_id),
  }));
  return { workout, exercises };
}

export async function addExercises(db: SQLiteDatabase, workoutId: number, exerciseIds: string[]) {
  const pos = (await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM workout_exercises WHERE workout_id=?', workoutId))!.n;
  for (const [i, exId] of exerciseIds.entries()) {
    const weId = (await db.runAsync('INSERT INTO workout_exercises (workout_id, exercise_id, position) VALUES (?,?,?)', workoutId, exId, pos + i)).lastInsertRowId;
    const last = await previousSets(db, exId, workoutId);
    const n = Math.max(1, Math.min(last.filter((s) => s.type !== 'warmup').length, 5)) || 3;
    for (let j = 0; j < (last.length ? n : 3); j++) {
      await db.runAsync('INSERT INTO workout_sets (we_id, position) VALUES (?,?)', weId, j); // empty: last time shows as a placeholder
    }
  }
}

export async function addSet(db: SQLiteDatabase, weId: number) {
  const last = await db.getFirstAsync<WSet>('SELECT * FROM workout_sets WHERE we_id=? ORDER BY position DESC LIMIT 1', weId);
  await db.runAsync('INSERT INTO workout_sets (we_id, position) VALUES (?,?)', weId, (last?.position ?? -1) + 1);
}

export const updateSet = (db: SQLiteDatabase, id: number, v: Partial<Pick<WSet, 'type' | 'weight' | 'reps' | 'duration_sec' | 'distance_m' | 'rpe'>>) => {
  const keys = Object.keys(v) as (keyof typeof v)[];
  if (!keys.length) return Promise.resolve();
  return db.runAsync(`UPDATE workout_sets SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`, ...keys.map((k) => v[k] ?? null), id);
};
export const getSet = (db: SQLiteDatabase, id: number) => db.getFirstAsync<WSet>('SELECT * FROM workout_sets WHERE id=?', id);
export const setDone = (db: SQLiteDatabase, id: number, done: boolean) =>
  db.runAsync('UPDATE workout_sets SET done=?, done_at=? WHERE id=?', done ? 1 : 0, done ? new Date().toISOString() : null, id);
export const deleteSet = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM workout_sets WHERE id=?', id);
export const removeExercise = (db: SQLiteDatabase, weId: number) => db.runAsync('DELETE FROM workout_exercises WHERE id=?', weId);
export const setWorkoutExerciseRest = (db: SQLiteDatabase, weId: number, sec: number | null) => db.runAsync('UPDATE workout_exercises SET rest_sec=? WHERE id=?', sec, weId);
export const setWorkoutExerciseNote = (db: SQLiteDatabase, weId: number, note: string | null) => db.runAsync('UPDATE workout_exercises SET notes=? WHERE id=?', note, weId);
export const setRestUntil = (db: SQLiteDatabase, workoutId: number, until: Date | null) =>
  db.runAsync('UPDATE workouts SET rest_until=? WHERE id=?', until ? until.toISOString() : null, workoutId);
/** Rest timer end times (outside components: they read the clock). */
export const restEndsIn = (sec: number) => new Date(Date.now() + sec * 1000);
export const shiftRest = (until: number, deltaSec: number) => new Date(Math.max(Date.now() + 1000, until + deltaSec * 1000));

export const renameWorkout = (db: SQLiteDatabase, id: number, name: string) => db.runAsync('UPDATE workouts SET name=? WHERE id=?', name, id);

/** A set someone filled in but didn't tick. */
export const isFilled = (s: Pick<WSet, 'weight' | 'reps' | 'duration_sec' | 'distance_m'>) => s.reps != null || s.duration_sec != null || s.distance_m != null || s.weight != null;

/** Totals for the finish screen and history. With `countUnticked`, filled-in sets that weren't ticked count too. */
export function workoutStats(exercises: WExercise[], start: string, end: Date | string, countUnticked: boolean) {
  const counted = exercises.flatMap((e) => e.sets.filter((s) => s.done || (countUnticked && isFilled(s))));
  const working = counted.filter((s) => s.type !== 'warmup');
  return {
    durationSec: Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000)),
    sets: working.length,
    volume: working.reduce((v, s) => v + (s.weight ?? 0) * (s.reps ?? 0), 0),
    reps: working.reduce((v, s) => v + (s.reps ?? 0), 0),
    exercises: exercises.filter((e) => e.sets.some((s) => s.done || (countUnticked && isFilled(s)))).length,
  };
}

/** Ends the workout. Unticked sets are counted (if filled in and `keepUnticked`) or dropped; empty exercises go. */
export async function finishWorkout(db: SQLiteDatabase, id: number, calendarEventId: string | null, keepUnticked = false) {
  await db.withTransactionAsync(async () => {
    if (keepUnticked)
      await db.runAsync(
        `UPDATE workout_sets SET done = 1, done_at = ?
         WHERE done = 0 AND (reps IS NOT NULL OR duration_sec IS NOT NULL OR distance_m IS NOT NULL OR weight IS NOT NULL)
           AND we_id IN (SELECT id FROM workout_exercises WHERE workout_id = ?)`,
        new Date().toISOString(),
        id,
      );
    await db.runAsync('DELETE FROM workout_sets WHERE done = 0 AND we_id IN (SELECT id FROM workout_exercises WHERE workout_id=?)', id);
    await db.runAsync('DELETE FROM workout_exercises WHERE workout_id=? AND id NOT IN (SELECT we_id FROM workout_sets)', id);
    await db.runAsync('UPDATE workouts SET end=?, rest_until=NULL, calendar_event_id=? WHERE id=?', new Date().toISOString(), calendarEventId, id);
  });
}
export const discardWorkout = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM workouts WHERE id=?', id);
/** Past workouts: delete one (its sets go with it). */
export const deleteWorkout = discardWorkout;

export const recentWorkouts = (db: SQLiteDatabase, limit = 10) =>
  db.getAllAsync<Workout & { sets: number; volume: number }>(
    `SELECT w.*, COUNT(ws.id) AS sets, COALESCE(SUM(CASE WHEN ws.type != 'warmup' THEN ws.weight * ws.reps END), 0) AS volume
     FROM workouts w LEFT JOIN workout_exercises we ON we.workout_id = w.id LEFT JOIN workout_sets ws ON ws.we_id = we.id
     WHERE w.end IS NOT NULL GROUP BY w.id ORDER BY w.start DESC LIMIT ?`,
    limit,
  );

// ---------- history & records ----------

/** Sets of this exercise from the most recent finished workout (for "Previous" and prefill). */
export async function previousSets(db: SQLiteDatabase, exerciseId: string, excludeWorkoutId: number) {
  const we = await db.getFirstAsync<{ id: number }>(
    `SELECT we.id FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id
     WHERE we.exercise_id = ? AND w.end IS NOT NULL AND w.id != ? ORDER BY w.start DESC LIMIT 1`,
    exerciseId,
    excludeWorkoutId,
  );
  if (!we) return [];
  return db.getAllAsync<WSet>('SELECT * FROM workout_sets WHERE we_id = ? ORDER BY position', we.id);
}

export type Session = { workout_id: number; start: string; sets: WSet[] };

/** All finished sessions of an exercise, newest first. */
export async function exerciseHistory(db: SQLiteDatabase, exerciseId: string, excludeWorkoutId = -1): Promise<Session[]> {
  const rows = await db.getAllAsync<WSet & { workout_id: number; start: string }>(
    `SELECT ws.*, w.id AS workout_id, w.start FROM workout_sets ws
     JOIN workout_exercises we ON we.id = ws.we_id JOIN workouts w ON w.id = we.workout_id
     WHERE we.exercise_id = ? AND w.end IS NOT NULL AND ws.done = 1 AND w.id != ?
     ORDER BY w.start DESC, ws.position`,
    exerciseId,
    excludeWorkoutId,
  );
  const sessions: Session[] = [];
  for (const r of rows) {
    let s = sessions[sessions.length - 1];
    if (!s || s.workout_id !== r.workout_id) sessions.push((s = { workout_id: r.workout_id, start: r.start, sets: [] }));
    s.sets.push(r);
  }
  return sessions;
}

export async function exerciseRecords(db: SQLiteDatabase, exerciseId: string, excludeWorkoutId = -1): Promise<Records> {
  const sessions = await exerciseHistory(db, exerciseId, excludeWorkoutId);
  return sessions.reduce((r, s) => addSession(r, s.sets), emptyRecords());
}

export type { ExerciseKind, SetType };

// ---------- cards & muscle stats ----------

export type CardExercise = { workout_id: number; exercise_id: string; name: string; images: string; primary_muscles: string; secondary_muscles: string; sets: number; working: number };
export type WorkoutCard = Workout & { sets: number; volume: number; exercises: CardExercise[] };

/** Finished workouts with their exercises (for the history cards), newest first. */
export async function workoutCards(db: SQLiteDatabase, limit: number): Promise<WorkoutCard[]> {
  const ws = await recentWorkouts(db, limit);
  if (!ws.length) return [];
  const ids = ws.map((w) => w.id);
  const ex = await db.getAllAsync<CardExercise>(
    `SELECT we.workout_id, we.exercise_id, e.name, e.images, e.primary_muscles, e.secondary_muscles,
            COUNT(ws.id) AS sets, SUM(CASE WHEN ws.type != 'warmup' THEN 1 ELSE 0 END) AS working
     FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id LEFT JOIN workout_sets ws ON ws.we_id = we.id
     WHERE we.workout_id IN (${ids.map(() => '?').join(',')}) GROUP BY we.id ORDER BY we.workout_id, we.position`,
    ...ids,
  );
  return ws.map((w) => ({ ...w, exercises: ex.filter((e) => e.workout_id === w.id) }));
}

/** Working sets per muscle in finished workouts between two dates (for the statistics heatmap). */
export async function muscleLoadBetween(db: SQLiteDatabase, from: Date, to: Date) {
  const rows = await db.getAllAsync<{ primary_muscles: string; secondary_muscles: string; working: number }>(
    `SELECT e.primary_muscles, e.secondary_muscles, COUNT(ws.id) AS working
     FROM workout_sets ws JOIN workout_exercises we ON we.id = ws.we_id JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
     WHERE w.end IS NOT NULL AND ws.done = 1 AND ws.type != 'warmup' AND w.start >= ? AND w.start < ?
     GROUP BY we.id`,
    from.toISOString(),
    to.toISOString(),
  );
  return loadFromCounts(rows);
}

/** Per-exercise working-set counts → sets per muscle (primary 1, secondary 0.5). */
export function loadFromCounts(rows: { primary_muscles: string; secondary_muscles: string; working: number }[]) {
  const load: Record<string, number> = {};
  for (const r of rows) {
    for (const m of parseList(r.primary_muscles)) load[m] = (load[m] ?? 0) + r.working;
    for (const m of parseList(r.secondary_muscles)) load[m] = (load[m] ?? 0) + r.working * 0.5;
  }
  return load;
}

/** Days (YYYY-MM-DD, local) with a finished workout between two dates. */
export const workoutDaysBetween = (db: SQLiteDatabase, from: Date, to: Date) =>
  db.getAllAsync<{ start: string }>('SELECT start FROM workouts WHERE end IS NOT NULL AND start >= ? AND start < ?', from.toISOString(), to.toISOString());

// ---------- supersets ----------

/** Puts this exercise in a superset with the next one (joins its group, or starts a new one). */
export async function supersetWithNext(db: SQLiteDatabase, workoutId: number, weId: number) {
  const list = await db.getAllAsync<{ id: number; superset: number | null }>('SELECT id, superset FROM workout_exercises WHERE workout_id=? ORDER BY position', workoutId);
  const i = list.findIndex((x) => x.id === weId);
  const next = list[i + 1];
  if (i < 0 || !next) return;
  const group = list[i].superset ?? next.superset ?? Math.max(0, ...list.map((x) => x.superset ?? 0)) + 1;
  await db.runAsync('UPDATE workout_exercises SET superset=? WHERE id IN (?, ?)', group, weId, next.id);
}
export const leaveSuperset = (db: SQLiteDatabase, weId: number) => db.runAsync('UPDATE workout_exercises SET superset=NULL WHERE id=?', weId);

/** Adds warm-up sets (from the warm-up calculator) before the first working set. */
export async function insertWarmups(db: SQLiteDatabase, weId: number, sets: { weight: number; reps: number }[]) {
  if (!sets.length) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE workout_sets SET position = position + ? WHERE we_id=?', sets.length, weId);
    for (const [i, s] of sets.entries())
      await db.runAsync("INSERT INTO workout_sets (we_id, position, type, weight, reps) VALUES (?,?, 'warmup', ?, ?)", weId, i, s.weight, s.reps);
  });
}

// ---------- body weight & measurements ----------

export const BODY_KINDS = [
  { kind: 'weight', label: 'Body weight', unit: 'kg' },
  { kind: 'body_fat', label: 'Body fat', unit: '%' },
  { kind: 'waist', label: 'Waist', unit: 'cm' },
  { kind: 'chest', label: 'Chest', unit: 'cm' },
  { kind: 'arms', label: 'Arms', unit: 'cm' },
  { kind: 'thighs', label: 'Thighs', unit: 'cm' },
  { kind: 'hips', label: 'Hips', unit: 'cm' },
  { kind: 'neck', label: 'Neck', unit: 'cm' },
] as const;
export type BodyLog = { id: number; date: string; kind: string; value: number };

export const bodyLogs = (db: SQLiteDatabase, kind: string) =>
  db.getAllAsync<BodyLog>('SELECT * FROM body_logs WHERE kind=? ORDER BY date DESC, id DESC LIMIT 200', kind);
export const latestBody = (db: SQLiteDatabase) =>
  db.getAllAsync<BodyLog>('SELECT b.* FROM body_logs b WHERE b.id = (SELECT id FROM body_logs WHERE kind=b.kind ORDER BY date DESC, id DESC LIMIT 1)');
/** One value per kind and day: logging again the same day replaces it. */
export async function logBody(db: SQLiteDatabase, kind: string, date: string, value: number) {
  await db.runAsync('DELETE FROM body_logs WHERE kind=? AND date=?', kind, date);
  await db.runAsync('INSERT INTO body_logs (date, kind, value) VALUES (?,?,?)', date, kind, value);
}
export const deleteBodyLog = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM body_logs WHERE id=?', id);

/** Start times of all finished workouts (calendar + streak). */
export const workoutStarts = (db: SQLiteDatabase) => db.getAllAsync<{ start: string }>('SELECT start FROM workouts WHERE end IS NOT NULL');
