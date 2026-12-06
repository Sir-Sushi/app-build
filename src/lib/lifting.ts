// Pure workout math (no app imports, so scripts/selfcheck.ts can test it).

export type ExerciseKind = 'weight_reps' | 'bodyweight' | 'weighted_bw' | 'assisted_bw' | 'duration' | 'distance_time';
export type SetType = 'normal' | 'warmup' | 'drop' | 'failure';

export type SetValues = {
  type: SetType;
  weight: number | null;
  reps: number | null;
  duration_sec: number | null;
  distance_m: number | null;
};

/** free-exercise-db category/equipment → how a set is logged. */
export function kindFor(category: string, equipment: string): ExerciseKind {
  if (category === 'cardio') return 'distance_time';
  if (category === 'stretching') return 'duration';
  if (equipment === 'body only') return 'bodyweight';
  return 'weight_reps';
}

/** Estimated one-rep max (Epley). 1 rep = the weight itself. */
export function est1rm(weight: number, reps: number) {
  if (!weight || !reps) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export const setVolume = (s: Pick<SetValues, 'weight' | 'reps'>) => (s.weight ?? 0) * (s.reps ?? 0);

export type Records = { heaviest: number; best1rm: number; bestSetVolume: number; bestSessionVolume: number; mostReps: number; longest: number; farthest: number };
export const emptyRecords = (): Records => ({ heaviest: 0, best1rm: 0, bestSetVolume: 0, bestSessionVolume: 0, mostReps: 0, longest: 0, farthest: 0 });

/** Warm-ups never count toward records. */
export const countsForRecords = (s: SetValues) => s.type !== 'warmup';

/** Folds one session's finished sets into the records. */
export function addSession(rec: Records, sets: SetValues[]): Records {
  const r = { ...rec };
  let session = 0;
  for (const s of sets.filter(countsForRecords)) {
    const w = s.weight ?? 0;
    const reps = s.reps ?? 0;
    r.heaviest = Math.max(r.heaviest, reps ? w : 0);
    r.best1rm = Math.max(r.best1rm, est1rm(w, reps));
    r.bestSetVolume = Math.max(r.bestSetVolume, w * reps);
    r.mostReps = Math.max(r.mostReps, reps);
    r.longest = Math.max(r.longest, s.duration_sec ?? 0);
    r.farthest = Math.max(r.farthest, s.distance_m ?? 0);
    session += w * reps;
  }
  r.bestSessionVolume = Math.max(r.bestSessionVolume, session);
  return r;
}

/** Which records a just-finished set beats (for the live PR banner). Session volume is checked at the end. */
export function newRecords(prev: Records, s: SetValues, kind: ExerciseKind): string[] {
  if (!countsForRecords(s)) return [];
  const w = s.weight ?? 0;
  const reps = s.reps ?? 0;
  const out: string[] = [];
  if (kind === 'weight_reps' || kind === 'weighted_bw') {
    if (reps && w > prev.heaviest && prev.heaviest > 0) out.push('Heaviest weight');
    if (est1rm(w, reps) > prev.best1rm && prev.best1rm > 0) out.push('Best 1RM');
    if (w * reps > prev.bestSetVolume && prev.bestSetVolume > 0) out.push('Best set volume');
  }
  if (kind === 'bodyweight' && reps > prev.mostReps && prev.mostReps > 0) out.push('Most reps');
  if (kind === 'duration' && (s.duration_sec ?? 0) > prev.longest && prev.longest > 0) out.push('Longest time');
  if (kind === 'distance_time' && (s.distance_m ?? 0) > prev.farthest && prev.farthest > 0) out.push('Farthest distance');
  return out;
}

export const fmtKg = (kg: number) => `${Math.round(kg * 10) / 10}`.replace(/\.0$/, '');
export function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// ---------- plate & warm-up calculators, streak ----------

export const BAR_KG = 20;
export const PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25];

/** Plates for ONE side of the bar to reach `total` kg (greedy, standard plates). `rest` = what couldn't be loaded. */
export function platesPerSide(total: number, bar = BAR_KG, plates = PLATES_KG) {
  let side = Math.max(0, (total - bar) / 2);
  const out: number[] = [];
  for (const p of plates) {
    while (side + 1e-9 >= p) {
      out.push(p);
      side -= p;
    }
  }
  return { plates: out, rest: Math.round(side * 2 * 100) / 100 };
}

/** Warm-up sets before a working weight: empty bar ×10, then ~40/60/80 % (rounded to 2.5 kg) with falling reps. */
export function warmupSets(working: number, bar = BAR_KG) {
  if (working <= bar) return [];
  const round = (kg: number) => Math.max(bar, Math.round(kg / 2.5) * 2.5);
  const steps = [
    { weight: bar, reps: 10 },
    { weight: round(working * 0.4), reps: 5 },
    { weight: round(working * 0.6), reps: 3 },
    { weight: round(working * 0.8), reps: 2 },
  ];
  // drop duplicates and anything not below the working weight
  return steps.filter((s, i) => s.weight < working && (i === 0 || s.weight > steps[i - 1].weight));
}

/** Monday (YYYY-MM-DD) of the week containing `d`, local time. */
const weekKey = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
};

/** Weeks in a row (ending this week, or last week if this week has none yet) with at least one workout. */
export function weekStreak(workoutDates: Date[], today = new Date()) {
  const weeks = new Set(workoutDates.map(weekKey));
  const d = new Date(today);
  if (!weeks.has(weekKey(d))) d.setDate(d.getDate() - 7); // this week isn't over yet
  let n = 0;
  while (weeks.has(weekKey(d))) {
    n++;
    d.setDate(d.getDate() - 7);
  }
  return n;
}

// ---------- progress charts ----------

/** One session of an exercise → best estimated 1RM, heaviest working set, volume (warm-ups don't count). */
export function sessionSummary(sets: SetValues[]) {
  const work = sets.filter(countsForRecords);
  return {
    e1rm: Math.max(0, ...work.map((s) => est1rm(s.weight ?? 0, s.reps ?? 0))),
    top: Math.max(0, ...work.filter((s) => s.reps).map((s) => s.weight ?? 0)),
    volume: work.reduce((v, s) => v + setVolume(s), 0),
  };
}

/** Finished workouts → one bucket per week (Monday start, local), oldest first, ending with this week. */
export function weeklyTotals(workouts: { start: string; end: string | null; sets: number; volume: number }[], weeks: number, today = new Date()) {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const starts = Array.from({ length: weeks }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7 * (weeks - 1 - i)));
  const out = starts.map((week) => ({ week, workouts: 0, sets: 0, volume: 0, minutes: 0 }));
  for (const w of workouts) {
    const t = new Date(w.start);
    let i = weeks - 1;
    while (i >= 0 && starts[i] > t) i--;
    if (i < 0 || t >= new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7)) continue;
    out[i].workouts++;
    out[i].sets += w.sets;
    out[i].volume += w.volume;
    out[i].minutes += w.end ? (new Date(w.end).getTime() - t.getTime()) / 60000 : 0;
  }
  return out;
}
