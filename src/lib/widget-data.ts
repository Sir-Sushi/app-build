// What the home and lock screen widgets show, worked out ahead of time: iOS shows each entry at its own moment without the app
// running, so "next" moves on by itself. Pure (no app imports at run time), checked in scripts/selfcheck.ts. The data comes from src/widgets.ts.
import { daySlots, slotKinds, type Slot } from './day-strip.ts';
import { mealLabel } from './nutrition.ts';

export type WidgetKind = 'meal' | 'workout' | 'homework' | 'study' | 'task' | 'event' | 'supplement' | 'lesson';
/** A timed thing on a day, as Today shows it. Cancelled lessons stay out. */
export type WidgetItem = { kind: WidgetKind; title: string; sub?: string; start: number; end: number; done?: boolean; url: string };

export type WidgetDay = {
  day: string; // YYYY-MM-DD
  start: number; // its midnight
  items: WidgetItem[]; // in time order
  water: number; // ml
  eaten: { kcal: number; protein: number };
  meals: { meal: string; at: number }[]; // planned, not eaten yet
  gym: { title: string; routineId: number } | null; // the planned routine still to do that day
};

export type WidgetInput = {
  now: number;
  days: [WidgetDay, WidgetDay]; // today and tomorrow
  end: number; // midnight after tomorrow: nothing is known from here on
  open: number; // to-dos still open today
  waterGoal: number;
  targets: { kcal: number; protein: number } | null;
  running: { name: string; start: number } | null;
};

/** One item on a widget. `on` = happening now. */
export type WidgetNext = { kind: WidgetKind; title: string; sub?: string; time: string; until: string; at: number; on: boolean; url: string };

/** What one entry carries. Stored natively, so no null or undefined values: a missing fact has no key. */
export type WidgetProps = {
  state: 'next' | 'done' | 'empty' | 'stale'; // stale: the app hasn't been opened for two days, so nothing is known
  day: string; // the day `water` belongs to; the native water tap checks it
  weekday: string; // "Fri"
  date: string; // "25 Dec"
  next: WidgetNext[]; // the item on now or next comes first
  tomorrow?: { title: string; time: string }; // when today has nothing left
  open: number;
  dots: string; // one letter per half hour, 07–23, see dotCodes
  water: number;
  waterGoal: number;
  kcal?: number; // left today; below 0 = over
  protein?: number;
  proteinGoal?: number;
  kcalGoal?: number;
  running?: { name: string; start: number };
  gym: 'resume' | 'start' | 'open';
  gymTitle?: string;
  gymUrl: string;
  foodUrl: string;
  mealTitle: string;
  key: 'food' | 'water' | 'gym' | 'none'; // the one orange key
};

export type WidgetEntry = { at: number; props: WidgetProps };

const MIN = 60000;
const HALF = 30 * MIN;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const hm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const MEAL_HOURS = [10, 15, 18]; // breakfast until 10, lunch until 15, snacks until 18, then dinner
/** The meal that fits the time of day. */
export const mealAt = (d: Date) => ['breakfast', 'lunch', 'snacks', 'dinner'][MEAL_HOURS.filter((h) => d.getHours() >= h).length];

const EARLY = 45 * MIN; // a planned meal is due from this long before its time …
const LATE = 3 * 60 * MIN; // … until this long after
/** The meal a photo taken now belongs to: the planned one that's due, else the one that fits the time of day. */
export function dueMeal(meals: WidgetDay['meals'], now: number): string {
  const due = meals.filter((m) => now >= m.at - EARLY && now < m.at + LATE);
  return due.at(-1)?.meal ?? mealAt(new Date(now));
}

/** What's on or next, first, then what follows, by Today's rule: a lesson on now wins, else the first item that isn't over or done. */
export function upcoming(items: WidgetItem[], now: number): WidgetItem[] {
  const left = items.filter((i) => !i.done && i.end > now).sort((a, b) => a.start - b.start || Number(a.kind === 'lesson') - Number(b.kind === 'lesson'));
  const lesson = left.find((i) => i.kind === 'lesson' && i.start <= now);
  return lesson ? [lesson, ...left.filter((i) => i !== lesson)] : left;
}

const DOT_ORDER = ['workout', 'study', 'homework', 'meal', 'supplement', 'task', 'event'] as const; // DESIGN.md, the display's dots
const KIND_CODE: Record<(typeof DOT_ORDER)[number], string> = { workout: 'g', study: 's', homework: 'h', meal: 'm', supplement: 'p', task: 't', event: 't' };
/** The day strip as letters: `.` free, `n` now, `l` lesson, g/s/h/m/p/t by kind; capitals = past. */
export function dotCodes(items: WidgetItem[], now: number): string {
  const at = new Date(now);
  const spans = items.map((i) => ({ ...i, start: new Date(i.start), end: new Date(i.end) }));
  const own = spans.filter((i) => i.kind !== 'lesson') as (Omit<(typeof spans)[number], 'kind'> & { kind: (typeof DOT_ORDER)[number] })[];
  const slots = daySlots(own, at, spans.filter((i) => i.kind === 'lesson'));
  const kinds = slotKinds(own, at, DOT_ORDER);
  const code = (s: Slot, i: number) => {
    if (s === 'now') return 'n';
    if (s === 'school') return 'l';
    if (s === 'schoolPast') return 'L';
    const k = kinds[i];
    if (!k || s === 'free' || s === 'cancelled') return '.';
    return s === 'past' ? KIND_CODE[k].toUpperCase() : KIND_CODE[k];
  };
  return slots.map(code).join('');
}

const SOON = 60 * MIN; // a meal or workout this close gets the orange key
function propsAt(input: WidgetInput, d: WidgetDay, now: number): WidgetProps {
  const left = upcoming(d.items, now);
  const date = new Date(now);
  const state = left.length ? 'next' : d.items.length ? 'done' : 'empty';
  const head = left[0];
  const soon = head && head.start <= now + SOON ? head.kind : null;
  const first = d === input.days[0] ? upcoming(input.days[1].items, input.days[1].start)[0] : undefined;
  const run = input.running;
  const meal = dueMeal(d.meals, now);
  const key = run || soon === 'workout' ? 'gym' : soon === 'meal' ? 'food' : state !== 'done' && d.water < input.waterGoal ? 'water' : 'none';
  return {
    state,
    day: d.day,
    weekday: DAYS[date.getDay()],
    date: `${date.getDate()} ${MONTHS[date.getMonth()]}`,
    next: left.slice(0, 5).map(({ kind, title, sub, start, end, url }) => ({ kind, title, ...(sub ? { sub } : null), time: hm(start), until: hm(end), at: start, on: start <= now, url })),
    ...(!head && first ? { tomorrow: { title: first.title, time: hm(first.start) } } : null),
    open: input.open,
    dots: dotCodes(d.items, now),
    water: d.water,
    waterGoal: input.waterGoal,
    ...(input.targets
      ? { kcal: Math.round(input.targets.kcal - d.eaten.kcal), protein: Math.round(input.targets.protein - d.eaten.protein), kcalGoal: Math.round(input.targets.kcal), proteinGoal: Math.round(input.targets.protein) }
      : null),
    ...(run ? { running: run } : null),
    gym: run ? 'resume' : d.gym ? 'start' : 'open',
    ...(run || d.gym ? { gymTitle: run?.name ?? d.gym!.title } : null),
    gymUrl: run ? 'aioplanner://workout' : d.gym ? `aioplanner://workout-start?routine=${d.gym.routineId}` : 'aioplanner://gym',
    foodUrl: `aioplanner://food-photo?meal=${meal}`,
    mealTitle: mealLabel(meal),
    key,
  };
}

/**
 * Every moment the widgets change until the end of tomorrow: when an item starts or ends, when another meal is due, each half hour
 * of the day strip, and midnight, where water and food start again. The last entry says the app has to be opened.
 */
export function widgetTimeline(input: WidgetInput): WidgetEntry[] {
  const [today, tomorrow] = input.days;
  const times = new Set<number>();
  for (const d of input.days) {
    for (const i of d.items) if (!i.done) times.add(i.start).add(i.end).add(i.start - SOON);
    for (const m of d.meals) times.add(m.at - EARLY).add(m.at + LATE);
    const at = new Date(d.start);
    for (const h of MEAL_HOURS) times.add(new Date(at.getFullYear(), at.getMonth(), at.getDate(), h).getTime());
  }
  const strip = new Date(today.start);
  strip.setHours(7);
  for (let i = 0; i <= 32; i++) times.add(strip.getTime() + i * HALF);
  times.add(tomorrow.start);
  const moments = [input.now, ...[...times].filter((t) => t > input.now && t < input.end).sort((a, b) => a - b)];
  const entries = moments.map((at) => ({ at, props: propsAt(input, at < tomorrow.start ? today : tomorrow, at) }));
  const last = new Date(input.end);
  const blank: WidgetDay = { day: `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`, start: input.end, items: [], water: 0, eaten: { kcal: 0, protein: 0 }, meals: [], gym: null };
  return [...entries, { at: input.end, props: { ...propsAt(input, blank, input.end), state: 'stale', key: 'none' } }];
}

/** A water tap the widget left for the app (scripts/ios/widget-water-tap.py writes them). */
export type WaterTap = { id: string; day: string; ml: number };
/** Reads one tap file; null when it isn't a whole, sensible tap. */
export function parseTap(name: string, text: string): WaterTap | null {
  const id = /^water-([\w-]+)\.json$/.exec(name)?.[1];
  if (!id) return null;
  try {
    const t = JSON.parse(text) as { day?: unknown; ml?: unknown };
    if (typeof t.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.day)) return null;
    if (typeof t.ml !== 'number' || !Number.isInteger(t.ml) || t.ml <= 0 || t.ml > 2000) return null;
    return { id, day: t.day, ml: t.ml };
  } catch {
    return null;
  }
}
