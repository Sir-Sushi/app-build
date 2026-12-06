import type { SQLiteDatabase } from 'expo-sqlite';
import { HEVY_CSV } from '@/data/hevy-workouts';
import { parseHevy } from '@/lib/hevy';

// Hevy exercise → library id (free-exercise-db), or a custom exercise [id, equipment, primary muscles] where the library has no match.
const LIBRARY: Record<string, string> = {
  'Lat Pulldown (Cable)': 'Wide-Grip_Lat_Pulldown',
  'Iso-Lateral Row (Machine)': 'Leverage_Iso_Row',
  'Iso-Lateral Chest Press (Machine)': 'Leverage_Chest_Press',
  'Incline Chest Press (Machine)': 'Leverage_Incline_Chest_Press',
  'Shoulder Press (Machine Plates)': 'Leverage_Shoulder_Press',
  'Triceps Rope Pushdown': 'Triceps_Pushdown_-_Rope_Attachment',
  'Overhead Triceps Extension (Cable)': 'Cable_Rope_Overhead_Triceps_Extension',
  'Hammer Curl (Cable)': 'Cable_Hammer_Curls_-_Rope_Attachment',
  'Chest Fly (Machine)': 'Butterfly',
  'Seated Cable Row - Bar Grip': 'Seated_Cable_Rows',
  'Reverse Fly Single Arm (Cable)': 'Cable_Rear_Delt_Fly',
  'Reverse Wrist Curl (Dumbbell)': 'Seated_Dumbbell_Palms-Down_Wrist_Curl',
  'Crunch (Machine)': 'Ab_Crunch_Machine',
  'Rear Delt Reverse Fly (Machine)': 'Reverse_Machine_Flyes',
};
const CUSTOM: Record<string, [string, string, string[]]> = {
  'Single Arm Lateral Raise (Cable)': ['hevy_single_arm_lateral_raise_cable', 'cable', ['shoulders']],
  'Behind the Back Curl (Cable)': ['hevy_behind_the_back_curl_cable', 'cable', ['biceps']],
  'Seated Cable Row - Bar Wide Grip': ['hevy_seated_cable_row_wide_grip', 'cable', ['middle back', 'lats']],
  'Iso-Lateral Low Row': ['hevy_iso_lateral_low_row', 'machine', ['middle back', 'lats']],
  'Back Extension (Machine)': ['hevy_back_extension_machine', 'machine', ['lower back']],
};

// From the public share pages (hevy.com/routine/XK3dbXM3GNh and /5dVva89jomw): [exercise, sets, rep range, rest sec]. Reps target = top of the range.
const ROUTINES: { name: string; exercises: [string, number, [number, number], number][] }[] = [
  {
    name: 'Chest day 🦐',
    exercises: [
      ['Iso-Lateral Chest Press (Machine)', 3, [4, 8], 60],
      ['Incline Chest Press (Machine)', 3, [4, 8], 60],
      ['Shoulder Press (Machine Plates)', 3, [4, 8], 60],
      ['Single Arm Lateral Raise (Cable)', 6, [6, 10], 60],
      ['Triceps Rope Pushdown', 3, [6, 8], 90],
      ['Overhead Triceps Extension (Cable)', 3, [6, 8], 60],
      ['Chest Fly (Machine)', 3, [4, 8], 60],
    ],
  },
  {
    name: 'Back it up 🔙',
    exercises: [
      ['Lat Pulldown (Cable)', 3, [4, 8], 60],
      ['Iso-Lateral Row (Machine)', 3, [4, 8], 60],
      ['Seated Cable Row - Bar Wide Grip', 3, [6, 8], 60],
      ['Reverse Fly Single Arm (Cable)', 3, [8, 10], 120],
      ['Behind the Back Curl (Cable)', 3, [6, 8], 60],
      ['Hammer Curl (Cable)', 3, [4, 8], 60],
      ['Reverse Wrist Curl (Dumbbell)', 3, [5, 6], 60],
    ],
  },
];

/** Hevy name → exercise id, creating the custom exercise if needed. Unknown names become custom too, so nothing is lost. */
async function exerciseId(db: SQLiteDatabase, name: string) {
  if (LIBRARY[name] && (await db.getFirstAsync('SELECT 1 FROM exercises WHERE id=?', LIBRARY[name]))) return LIBRARY[name];
  const [id, equipment, muscles] = CUSTOM[name] ?? [`hevy_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, null, []];
  await db.runAsync("INSERT OR IGNORE INTO exercises (id, name, kind, equipment, category, primary_muscles, custom) VALUES (?,?,'weight_reps',?,'strength',?,1)", id, name, equipment, JSON.stringify(muscles));
  return id;
}

/**
 * Migration v7: the Hevy history (bundled CSV) and the two Hevy routines. Idempotent: a workout whose start time
 * already exists is skipped, and so is a routine whose name exists. Runs inside the migration's transaction.
 */
export async function importHevy(db: SQLiteDatabase) {
  for (const w of parseHevy(HEVY_CSV)) {
    const start = w.start.toISOString();
    if (await db.getFirstAsync('SELECT 1 FROM workouts WHERE start=?', start)) continue;
    const workoutId = (await db.runAsync('INSERT INTO workouts (name, start, end, notes) VALUES (?,?,?,?)', w.title, start, w.end.toISOString(), w.notes)).lastInsertRowId;
    for (const [i, ex] of w.exercises.entries()) {
      const weId = (await db.runAsync('INSERT INTO workout_exercises (workout_id, exercise_id, position, notes) VALUES (?,?,?,?)', workoutId, await exerciseId(db, ex.name), i, ex.notes)).lastInsertRowId;
      for (const [j, s] of ex.sets.entries())
        await db.runAsync(
          'INSERT INTO workout_sets (we_id, position, type, weight, reps, duration_sec, distance_m, rpe, done, done_at) VALUES (?,?,?,?,?,?,?,?,1,?)',
          weId,
          j,
          s.type,
          s.weight,
          s.reps,
          s.duration_sec,
          s.distance_m,
          s.rpe,
          w.end.toISOString(),
        );
    }
  }
  for (const r of ROUTINES) {
    if (await db.getFirstAsync('SELECT 1 FROM routines WHERE name=?', r.name)) continue;
    const pos = (await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM routines'))!.n;
    const notes = r.exercises.map(([name, , [lo, hi]]) => `${name}: ${lo}–${hi} reps`).join('\n');
    const routineId = (await db.runAsync('INSERT INTO routines (name, position, notes) VALUES (?,?,?)', r.name, pos, `From Hevy. Rep ranges:\n${notes}`)).lastInsertRowId;
    for (const [i, [name, sets, [, hi], rest]] of r.exercises.entries()) {
      const targets = Array.from({ length: sets }, () => ({ type: 'normal', weight: null, reps: hi, duration_sec: null, distance_m: null }));
      await db.runAsync('INSERT INTO routine_exercises (routine_id, exercise_id, position, rest_sec, sets) VALUES (?,?,?,?,?)', routineId, await exerciseId(db, name), i, rest, JSON.stringify(targets));
    }
  }
}
