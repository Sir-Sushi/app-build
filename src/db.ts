import type { SQLiteDatabase } from 'expo-sqlite';
import { seedExercises } from '@/gym';
import { importHevy } from '@/hevy-import';

// Each entry is one schema version (SQL, or a function that seeds data). Append new entries, never edit old ones.
const MIGRATIONS: (string | ((db: SQLiteDatabase) => Promise<void>))[] = [
  // v1: shared event model, tasks, key/value settings
  `
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('workout','meal','study','task','class','other')),
    title TEXT NOT NULL,
    start TEXT NOT NULL,          -- ISO 8601
    end TEXT NOT NULL,            -- ISO 8601
    calendar_event_id TEXT,       -- id in the iOS "Planner" calendar, if mirrored
    data TEXT                     -- JSON for type-specific details (routine id, meal id, ...)
  );
  CREATE INDEX events_start ON events(start);

  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    due TEXT,                     -- ISO 8601
    done INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual'  -- manual | webuntis | gmail
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2: tasks get time blocks, repeat, reminder. `due` is now a local date YYYY-MM-DD (NULL = inbox).
  `
  ALTER TABLE tasks ADD COLUMN notes TEXT;
  ALTER TABLE tasks ADD COLUMN start TEXT;               -- ISO; set = time-blocked on the timeline
  ALTER TABLE tasks ADD COLUMN duration_min INTEGER NOT NULL DEFAULT 30;
  ALTER TABLE tasks ADD COLUMN repeat TEXT NOT NULL DEFAULT 'none';
  ALTER TABLE tasks ADD COLUMN remind_min INTEGER;       -- minutes before start (or 09:00 on due day); NULL = no reminder
  ALTER TABLE tasks ADD COLUMN notification_id TEXT;
  ALTER TABLE tasks ADD COLUMN done_at TEXT;
  CREATE INDEX tasks_due ON tasks(due);
  `,
  // v3: workouts. Exercise kinds: weight_reps | bodyweight | weighted_bw | assisted_bw | duration | distance_time
  `
  CREATE TABLE exercises (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    equipment TEXT,
    category TEXT,
    primary_muscles TEXT NOT NULL DEFAULT '[]',   -- JSON array
    secondary_muscles TEXT NOT NULL DEFAULT '[]',
    steps TEXT NOT NULL DEFAULT '[]',
    images TEXT NOT NULL DEFAULT '[]',            -- paths in free-exercise-db
    custom INTEGER NOT NULL DEFAULT 0,
    rest_sec INTEGER                              -- default rest for this exercise; NULL = app default
  );
  CREATE TABLE routine_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE routines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    folder_id INTEGER REFERENCES routine_folders(id) ON DELETE SET NULL,
    position INTEGER NOT NULL DEFAULT 0,
    notes TEXT
  );
  CREATE TABLE routine_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    exercise_id TEXT NOT NULL REFERENCES exercises(id),
    position INTEGER NOT NULL,
    rest_sec INTEGER,
    sets TEXT NOT NULL DEFAULT '[]'               -- JSON [{type, weight, reps, duration_sec, distance_m}] targets
  );
  CREATE TABLE workouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    routine_id INTEGER REFERENCES routines(id) ON DELETE SET NULL,
    start TEXT NOT NULL,
    end TEXT,                                      -- NULL = in progress
    notes TEXT,
    rest_until TEXT,                               -- running rest timer, survives reloads
    calendar_event_id TEXT
  );
  CREATE TABLE workout_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    exercise_id TEXT NOT NULL REFERENCES exercises(id),
    position INTEGER NOT NULL,
    rest_sec INTEGER,
    notes TEXT
  );
  CREATE TABLE workout_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    we_id INTEGER NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'normal',           -- normal | warmup | drop | failure
    weight REAL,                                   -- kg (assisted: assistance kg)
    reps INTEGER,
    duration_sec INTEGER,
    distance_m REAL,
    rpe REAL,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT
  );
  CREATE INDEX workout_exercises_ex ON workout_exercises(exercise_id);
  CREATE INDEX workout_sets_we ON workout_sets(we_id);
  CREATE INDEX workouts_start ON workouts(start);
  `,
  // v4: the exercise library (free-exercise-db, public domain)
  seedExercises,
  // v5: supersets (exercises sharing a group number are done back to back), body weight + measurements
  `
  ALTER TABLE workout_exercises ADD COLUMN superset INTEGER;
  CREATE TABLE body_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,                            -- YYYY-MM-DD
    kind TEXT NOT NULL,                            -- weight | body_fat | waist | chest | arms | thighs | hips | neck
    value REAL NOT NULL                            -- kg, % or cm
  );
  CREATE INDEX body_logs_kind ON body_logs(kind, date);
  `,
  // v6: nutrition. Foods hold values per 100 g; logs keep a snapshot so editing/deleting a food never changes past days.
  `
  CREATE TABLE foods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode TEXT UNIQUE,                           -- Open Food Facts code (cached product); NULL for custom foods + recipes
    name TEXT NOT NULL,
    brand TEXT,
    source TEXT NOT NULL DEFAULT 'off',            -- off | custom | recipe
    kcal REAL NOT NULL,
    protein REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    fibre REAL,
    sugar REAL,
    salt REAL,
    serving_g REAL,                                -- one serving in grams, if known
    serving_label TEXT,
    servings REAL                                  -- recipes: how many servings the whole pot makes
  );
  CREATE TABLE food_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,                            -- YYYY-MM-DD
    meal TEXT NOT NULL,                            -- breakfast | pre | lunch | snacks | post | dinner
    food_id INTEGER REFERENCES foods(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    grams REAL,                                    -- NULL = quick add
    kcal REAL NOT NULL,
    protein REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    fibre REAL,
    sugar REAL,
    salt REAL,
    planned INTEGER NOT NULL DEFAULT 0,            -- 1 = planned, not eaten yet (doesn't count)
    time TEXT,                                     -- HH:MM, planned meals show at this time on Today
    created_at TEXT NOT NULL
  );
  CREATE INDEX food_logs_date ON food_logs(date);
  CREATE INDEX food_logs_food ON food_logs(food_id);
  CREATE TABLE saved_meals (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
  CREATE TABLE saved_meal_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meal_id INTEGER NOT NULL REFERENCES saved_meals(id) ON DELETE CASCADE,
    food_id INTEGER REFERENCES foods(id) ON DELETE SET NULL,
    name TEXT NOT NULL, grams REAL, kcal REAL NOT NULL, protein REAL NOT NULL, carbs REAL NOT NULL, fat REAL NOT NULL, fibre REAL, sugar REAL, salt REAL
  );
  CREATE TABLE recipe_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
    food_id INTEGER NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
    grams REAL NOT NULL
  );
  CREATE TABLE water_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, ml INTEGER NOT NULL);
  CREATE INDEX water_logs_date ON water_logs(date);
  `,
  // v7: Hevy history (bundled CSV export) + the two Hevy routines, skipping anything already there
  importHevy,
  // v8: tasks imported from elsewhere (WebUntis homework) remember their id there, so syncing never duplicates them
  `
  ALTER TABLE tasks ADD COLUMN external_id TEXT;
  CREATE UNIQUE INDEX tasks_external_id ON tasks(external_id);
  `,
  // v9: Gmail triage. One row per email ever seen, so nothing is fetched or sent to the AI twice.
  `
  CREATE TABLE gmail_messages (
    id TEXT PRIMARY KEY,              -- Gmail message id
    received TEXT NOT NULL,           -- ISO
    sender TEXT NOT NULL,
    subject TEXT NOT NULL,
    excerpt TEXT,                     -- Gmail's snippet, kept only until the AI has judged it
    important INTEGER,                -- NULL = waiting for the AI, 0 = skipped/unimportant, 1 = important
    reason TEXT,
    task_title TEXT,
    task_due TEXT,                    -- YYYY-MM-DD or NULL
    state TEXT NOT NULL DEFAULT 'new' -- new | accepted | hidden
  );
  CREATE INDEX gmail_received ON gmail_messages(received);
  `,
  // v10: smart scheduling. auto: NULL = may be placed, 1 = placed by the scheduler (may move it), 0 = pinned by hand.
  // The AI's estimate per task (minutes, priority 1–3), asked once (ai_at).
  `
  ALTER TABLE tasks ADD COLUMN auto INTEGER;
  ALTER TABLE tasks ADD COLUMN priority INTEGER;
  ALTER TABLE tasks ADD COLUMN ai_min INTEGER;
  ALTER TABLE tasks ADD COLUMN ai_at TEXT;
  UPDATE tasks SET auto = 0 WHERE start IS NOT NULL;
  `,
  // v11: a hard end (ISO) for tasks that are pointless after it: homework's hand-in lesson, a study session's exam day
  'ALTER TABLE tasks ADD COLUMN deadline TEXT;',
  // v12: 1 = a planned food the scheduler chose (it may replace it); NULL = logged or planned by hand
  'ALTER TABLE food_logs ADD COLUMN auto INTEGER;',
  // v13: supplements. anchor: breakfast | lunch | pre | post | dinner | bedtime | time (then `time` HH:MM). days: bitmask by
  // Date.getDay() (Sunday = bit 0). A linked food (with grams per dose) is logged to food_logs when ticked, so it counts in macros.
  `
  CREATE TABLE supplements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    dose REAL NOT NULL,
    unit TEXT NOT NULL,
    anchor TEXT NOT NULL,
    time TEXT,
    days INTEGER NOT NULL DEFAULT 127,
    food_id INTEGER REFERENCES foods(id) ON DELETE SET NULL,
    grams REAL,
    position INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created TEXT NOT NULL             -- YYYY-MM-DD: not due (or missed) before this day
  );
  CREATE TABLE supplement_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplement_id INTEGER NOT NULL REFERENCES supplements(id) ON DELETE CASCADE,
    date TEXT NOT NULL,               -- YYYY-MM-DD
    taken_at TEXT NOT NULL,           -- ISO
    food_log_id INTEGER,              -- the food_logs row it created, if any
    UNIQUE (supplement_id, date)
  );
  CREATE INDEX supplement_logs_date ON supplement_logs(date);
  `,
  // v14: Jarvis. What was said, kept on the phone: questions, answers and briefings. `sent` is the exact text that went to the AI
  // with a question (NULL = nothing left the phone), so "what do you know about me?" can show it.
  `
  CREATE TABLE assistant_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,                 -- ISO
    role TEXT NOT NULL CHECK (role IN ('user', 'jarvis')),
    kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'morning', 'evening')),
    text TEXT NOT NULL,
    sent TEXT,
    local INTEGER NOT NULL DEFAULT 0  -- 1 = answered on the phone; never sent along later either
  );
  CREATE INDEX assistant_messages_at ON assistant_messages(at);
  `,
  // v15: water taps on the widget (src/widgets.ts): an id is here from the moment its glass is in water_logs until its file is
  // gone, so a tap the app reads twice (a crash in between) still counts once.
  `
  CREATE TABLE widget_taps (id TEXT PRIMARY KEY);
  `,
  // v16: gym sessions, planned and finished, which used to be events in the iOS calendar (src/gym-events.ts)
  `
  CREATE TABLE gym_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    start TEXT NOT NULL,              -- ISO
    end TEXT NOT NULL,                -- ISO
    notes TEXT NOT NULL DEFAULT '',   -- tags: aio:routine:<id>, aio:auto, aio:workout
    ical_id TEXT UNIQUE               -- the iOS event it was taken over from
  );
  CREATE INDEX gym_events_start ON gym_events(start);
  `,
];

export async function getSetting<T>(db: SQLiteDatabase, key: string, fallback: T): Promise<T> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value) as T) : fallback;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: unknown) {
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, JSON.stringify(value));
}

export async function migrate(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    await db.withTransactionAsync(async () => {
      const m = MIGRATIONS[version];
      if (typeof m === 'string') await db.execAsync(m);
      else await m(db);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
    version++;
  }
}
