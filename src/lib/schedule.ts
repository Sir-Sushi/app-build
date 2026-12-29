// Smart scheduling, the pure part (no React Native), so scripts/selfcheck.ts can test it. Times are epoch ms.
// Rules: docs/research/06-smart-scheduling.md.

export type Span = { start: number; end: number };
/** Something to place: `minutes` long, inside [earliest, deadline]. Lower `rank` goes first among equal deadlines. */
export type Job = { key: string; minutes: number; earliest: number; deadline: number; rank: number; late?: boolean }; // late: past its deadline, take the next free time rather than none

export const BUFFER_MIN = 15;
const MIN = 60000;

/** When the planner may use a day: until `schoolTo` after school, `freeFrom`–`freeTo` on days without. HH:MM. */
export type DayHours = { schoolTo: string; freeFrom: string; freeTo: string };
export const DAY_HOURS: DayHours = { schoolTo: '21:00', freeFrom: '10:00', freeTo: '20:00' };

/** Where blocks may go on `day` (local midnight): school days from the last lesson + buffer, else the free-day hours. */
export function dayWindow(day: Date, lessons: Span[], hours: DayHours = DAY_HOURS): Span {
  const at = (hm: string) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hm.slice(0, 2)), Number(hm.slice(3, 5))).getTime();
  if (!lessons.length) return { start: at(hours.freeFrom), end: at(hours.freeTo) };
  return { start: Math.max(...lessons.map((l) => l.end)) + BUFFER_MIN * MIN, end: at(hours.schoolTo) };
}

/** `windows` minus `busy`, each busy span padded by the buffer on both sides (0 for time that is only kept free). */
export function freeSlots(windows: Span[], busy: Span[], bufferMin = BUFFER_MIN): Span[] {
  const pad = busy.map((b) => ({ start: b.start - bufferMin * MIN, end: b.end + bufferMin * MIN })).sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const w of [...windows].sort((a, b) => a.start - b.start)) {
    let from = w.start;
    for (const b of pad) {
      if (b.end <= from || b.start >= w.end) continue;
      if (b.start > from) out.push({ start: from, end: b.start });
      from = Math.max(from, b.end);
    }
    if (from < w.end) out.push({ start: from, end: w.end });
  }
  return out;
}

/** True when `s` lies inside one free slot (an existing block that can stay where it is). */
export const fits = (s: Span, free: Span[]) => free.some((f) => f.start <= s.start && s.end <= f.end);

/**
 * Greedy first fit: earliest deadline first, then rank, then shorter first; each job takes the earliest free time that
 * fits before its deadline, and a buffer after it. Returns start times by key, and the keys that didn't fit.
 */
export function plan(jobs: Job[], free: Span[]) {
  const slots = free.map((f) => ({ ...f })).sort((a, b) => a.start - b.start);
  const placed = new Map<string, number>();
  const unplaced: string[] = [];
  const order = [...jobs].sort((a, b) => a.deadline - b.deadline || a.rank - b.rank || a.minutes - b.minutes);
  for (const j of order) {
    const len = j.minutes * MIN;
    const fitsIn = (until: number) => (s: Span) => Math.max(s.start, j.earliest) + len <= Math.min(s.end, until);
    let i = slots.findIndex(fitsIn(j.deadline));
    if (i < 0 && j.late) i = slots.findIndex(fitsIn(Infinity));
    if (i < 0) {
      unplaced.push(j.key);
      continue;
    }
    const s = slots[i];
    const st = Math.max(s.start, j.earliest);
    placed.set(j.key, st);
    // what's left of the slot: before the block, and after it plus the buffer
    const rest = [
      { start: s.start, end: st - BUFFER_MIN * MIN },
      { start: st + len + BUFFER_MIN * MIN, end: s.end },
    ].filter((r) => r.end - r.start >= 15 * MIN);
    slots.splice(i, 1, ...rest);
  }
  return { placed, unplaced };
}

/** Days before an exam for n study sessions (n is clamped to 1–5). */
export function studyOffsets(n: number) {
  const k = Math.min(5, Math.max(1, Math.round(n) || 3));
  return [[1], [3, 1], [7, 3, 1], [14, 7, 3, 1], [14, 7, 5, 3, 1]][k - 1];
}

/** Which part of the gym split a routine or workout name belongs to (-1: none). "Arms & core" matches "Arm day" or "Core",
 * "Legs" matches "Leg day". */
export function partOf(split: string[], name: string) {
  const n = name.toLowerCase();
  return split.findIndex((p) =>
    p
      .toLowerCase()
      .split(/[\s&/,+]+/)
      .filter(Boolean)
      .some((w) => n.includes(w.replace(/s$/, ''))),
  );
}

/** `count` days spread evenly over `days` (in order), e.g. 3 of Mon–Sun → Mon, Wed, Fri. */
export function spreadDays<T>(days: T[], count: number): T[] {
  if (count <= 0 || !days.length) return [];
  if (count >= days.length) return days;
  return Array.from({ length: count }, (_, i) => days[Math.floor((i * days.length) / count)]);
}

/** In the notes of a workout that was put off into another week: the day it was planned for. */
export const insteadTag = (ymd: string) => `aio:instead:${ymd}`;
export const insteadOf = (notes: string | null | undefined) => notes?.match(/aio:instead:(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;

const PUT_OFF_DAYS = 14;
/**
 * New start times for the workouts after one that goes on `first` (local midnight). `later` are their starts, in order. Each one that is
 * now too close to the one before moves to the next day where `place` finds a time; the order stays, and there are as many days between
 * two as in the old plan (two at most). Null when there is no room.
 */
export function postpone(first: Date, later: number[], place: (i: number, day: Date) => number | null): number[] | null {
  const midnight = (ms: number) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  };
  const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const gaps = later.slice(1).map((s, i) => Math.round((midnight(s).getTime() - midnight(later[i]).getTime()) / 86400000));
  const gap = Math.min(2, Math.max(1, gaps.length ? Math.min(...gaps) : 1));
  const out: number[] = [];
  let before = first;
  for (let i = 0; i < later.length; i++) {
    const soonest = plus(before, gap);
    let start: number | null = midnight(later[i]) >= soonest ? later[i] : null;
    for (let n = 0; start == null && n < PUT_OFF_DAYS; n++) start = place(i, plus(soonest, n));
    if (start == null) return null;
    out.push(start);
    before = midnight(start);
  }
  return out;
}

// ---------- meals ----------

export type MealSlot = { meal: string; at: number };
const MEAL_MIN = 30;
/** Share of the day's food per meal; only the meals of the day count, so they always add up to the whole day. */
export const MEAL_WEIGHT: Record<string, number> = { breakfast: 25, lunch: 30, snacks: 15, pre: 10, post: 20, dinner: 30 };

/**
 * When to eat on `day` around school and the gym: breakfast 45 min before school (else 09:00), lunch from 12:30 in the first
 * gap that fits (a lunch break, else after school), pre-workout 1 h before the gym, post-workout 15 min after it, dinner from
 * 19:00 (1½ h after post-workout; when that's after 21:00, dinner is the post-workout meal), a snack between lunch and dinner
 * on days without pre-workout. Meals never overlap a lesson.
 */
export function mealTimes(day: Date, lessons: Span[], gym: Span | null): MealSlot[] {
  const at = (h: number, m = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
  const clash = (t: number) => lessons.find((l) => t < l.end && t + MEAL_MIN * MIN > l.start);
  const free = (t: number) => {
    for (let l = clash(t); l; l = clash(t)) t = l.end;
    return t;
  };
  const out: MealSlot[] = [];
  const first = lessons.length ? Math.min(...lessons.map((l) => l.start)) : null;
  out.push({ meal: 'breakfast', at: first != null ? Math.max(at(6, 30), first - 45 * MIN) : at(9) });
  const lunch = free(at(12, 30));
  out.push({ meal: 'lunch', at: lunch });
  let dinner = free(at(19));
  let pre = false;
  if (gym) {
    const p = gym.start - 60 * MIN;
    if (!clash(p) && p >= lunch + 90 * MIN) {
      out.push({ meal: 'pre', at: p });
      pre = true;
    }
    const post = gym.end + 15 * MIN;
    if (post + 90 * MIN <= at(21)) {
      out.push({ meal: 'post', at: post });
      dinner = Math.max(dinner, post + 90 * MIN);
    } else dinner = free(post);
  }
  const snack = free(Math.round((lunch + dinner) / 2 / (5 * MIN)) * 5 * MIN);
  if (!pre && snack >= lunch + 120 * MIN && snack <= dinner - 90 * MIN && !(gym && snack < gym.end && snack + MEAL_MIN * MIN > gym.start)) out.push({ meal: 'snacks', at: snack });
  out.push({ meal: 'dinner', at: dinner });
  return out.sort((a, b) => a.at - b.at);
}

export type Macros = { kcal: number; protein: number; carbs: number; fat: number };
const MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const;

/** How long after its time a meal can still be eaten as planned; after that it counts as skipped. */
export const MEAL_GRACE_MIN = 60;

/** A food log as the meal planner sees it. `shake`: logged by a ticked supplement. `at`: when it's planned (null once eaten). */
export type MealLog = Macros & { id: number; meal: string; planned: boolean; auto: boolean; shake: boolean; at: number | null };

/**
 * The day's meals still to plan, each with its share of what's left of `goal`, and which of the planner's own logs (`replace`)
 * make way for them. What was eaten counts as eaten, whatever had been planned. A planned meal nobody logged stops counting
 * `MEAL_GRACE_MIN` after its time, so its share goes to the meals after it.
 */
export function openMeals<T extends MealLog>(logs: T[], slots: MealSlot[], goal: Macros, now: number) {
  const cut = now - MEAL_GRACE_MIN * MIN;
  const past = (l: T) => l.at != null && l.at <= cut;
  // a shake counts toward the day but leaves its meal open: the meal shrinks instead (decided 2026-12-08)
  const eaten = new Set(logs.filter((l) => !l.planned && !l.shake).map((l) => l.meal));
  const byHand = new Set(logs.filter((l) => l.planned && !l.auto && !eaten.has(l.meal)).map((l) => l.meal)); // planned or edited by hand: left alone
  const ahead = slots.filter((s) => s.at > cut && !eaten.has(s.meal) && !byHand.has(s.meal));
  // the planner's foods go when their meal was eaten (as something else) or is planned again; a skipped meal keeps showing them
  const replace = logs.filter((l) => l.planned && l.auto && !byHand.has(l.meal) && (eaten.has(l.meal) || !past(l) || ahead.some((s) => s.meal === l.meal)));
  const counted = logs.filter((l) => !replace.includes(l) && !past(l));
  const weight = ahead.reduce((s, m) => s + MEAL_WEIGHT[m.meal], 0);
  const left = (k: keyof Macros) => Math.max(0, goal[k] - counted.reduce((s, l) => s + l[k], 0));
  const meals = ahead.map((s) => ({ ...s, target: Object.fromEntries(MACROS.map((k) => [k, (left(k) * MEAL_WEIGHT[s.meal]) / weight])) as Macros }));
  return { meals, replace };
}

/**
 * Grams of each food (values per 100 g) so the meal comes as close as it can to `t`: least squares on relative error
 * (kcal counts double), by coordinate descent, each portion 0–`maxG` g, rounded to 5 g; under 10 g is left out (0).
 * A macro's error is never weighed against less than a fifth of the meal's kcal: with the day's protein already eaten its
 * target is 0, and a few grams over would otherwise outweigh all the kcal still missing.
 */
export function portions(foods: Macros[], t: Macros, maxG = 500): number[] {
  const least: Macros = { kcal: 1, protein: t.kcal / 5 / 4, carbs: t.kcal / 5 / 4, fat: t.kcal / 5 / 9 };
  const w = MACROS.map((k) => (k === 'kcal' ? 2 : 1) / Math.max(1, least[k], t[k]) ** 2);
  const g = foods.map(() => 100);
  for (let it = 0; it < 200; it++)
    foods.forEach((f, i) => {
      let num = 0;
      let den = 0;
      MACROS.forEach((k, m) => {
        const a = f[k] / 100;
        const rest = foods.reduce((s, o, j) => (j === i ? s : s + (o[k] / 100) * g[j]), 0);
        num += w[m] * a * (t[k] - rest);
        den += w[m] * a * a;
      });
      g[i] = den ? Math.min(maxG, Math.max(0, num / den)) : 0;
    });
  return g.map((x) => (x < 10 ? 0 : Math.round(x / 5) * 5));
}
