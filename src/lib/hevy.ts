// Hevy CSV export → workouts (pure, so scripts/selfcheck.ts can test it).
import type { SetType } from './lifting';

export type HevySet = { type: SetType; weight: number | null; reps: number | null; duration_sec: number | null; distance_m: number | null; rpe: number | null };
export type HevyWorkout = { title: string; start: Date; end: Date; notes: string | null; exercises: { name: string; notes: string | null; sets: HevySet[] }[] };

/** RFC 4180 CSV: quoted fields, "" escapes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else field += c;
  }
  if (field || row.length) endRow();
  return rows.filter((r) => r.some(Boolean));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "30 Nov 2026, 21:38" (phone-local time) → Date. */
export function parseHevyDate(s: string) {
  const m = /^(\d{1,2}) (\w{3}) (\d{4}), (\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m || !MONTHS.includes(m[2])) throw new Error(`Unknown Hevy date: ${s}`);
  return new Date(+m[3], MONTHS.indexOf(m[2]), +m[1], +m[4], +m[5]);
}

const SET_TYPES: Record<string, SetType> = { normal: 'normal', warmup: 'warmup', dropset: 'drop', failure: 'failure' };
const num = (s: string | undefined) => (s && s.trim() !== '' ? Number(s) : null);

/** One row per set → workouts (by start time) → exercises (in order of appearance) → sets. */
export function parseHevy(text: string): HevyWorkout[] {
  const [head, ...rows] = parseCsv(text);
  const col = (r: string[], name: string) => r[head.indexOf(name)];
  if (!head.includes('start_time') || !head.includes('exercise_title')) throw new Error('Not a Hevy workout export');
  const byStart = new Map<string, HevyWorkout>();
  for (const r of rows) {
    const key = col(r, 'start_time');
    let w = byStart.get(key);
    if (!w) byStart.set(key, (w = { title: col(r, 'title'), start: parseHevyDate(key), end: parseHevyDate(col(r, 'end_time')), notes: col(r, 'description') || null, exercises: [] }));
    const name = col(r, 'exercise_title');
    let ex = w.exercises[w.exercises.length - 1];
    if (!ex || ex.name !== name) w.exercises.push((ex = { name, notes: col(r, 'exercise_notes') || null, sets: [] }));
    const km = num(col(r, 'distance_km'));
    ex.sets.push({
      type: SET_TYPES[col(r, 'set_type')] ?? 'normal',
      weight: num(col(r, 'weight_kg')),
      reps: num(col(r, 'reps')),
      duration_sec: num(col(r, 'duration_seconds')),
      distance_m: km == null ? null : km * 1000,
      rpe: num(col(r, 'rpe')),
    });
  }
  return [...byStart.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
}
