// Supplements (part of Nutrition, PLAN.md Step 3): when each one is due, from the day's plan rather than clock times. Pure, checked in
// scripts/selfcheck.ts.

export const ANCHORS = [
  { id: 'breakfast', label: 'With breakfast' },
  { id: 'lunch', label: 'With lunch' },
  { id: 'pre', label: 'Before the workout' },
  { id: 'post', label: 'After the workout' },
  { id: 'dinner', label: 'With dinner' },
  { id: 'bedtime', label: 'Before bed' },
  { id: 'time', label: 'At a set time' },
] as const;
export type Anchor = (typeof ANCHORS)[number]['id'];
export const anchorLabel = (a: string) => ANCHORS.find((x) => x.id === a)?.label ?? a;

export const UNITS = ['g', 'mg', 'µg', 'IU', 'ml', 'capsule', 'tablet', 'scoop'] as const;
/** "5 g", "2000 IU", "2 capsules". */
export function fmtDose(dose: number, unit: string) {
  const n = Number.isInteger(dose) ? String(dose) : String(Math.round(dose * 10) / 10);
  const word = unit === 'capsule' || unit === 'tablet' || unit === 'scoop';
  return `${n} ${word && dose !== 1 ? `${unit}s` : unit}`;
}

/** Days of the week as a bitmask, bit = Date.getDay() (Sunday 0). */
export const EVERY_DAY = 127;
export const dueOnDay = (days: number, d: Date) => ((days >> d.getDay()) & 1) === 1;

/** A day's plan, as far as supplements care: planned meal times (HH:MM by meal id), the gym slot, bedtime (HH:MM). */
export type DayPlan = { meals: Partial<Record<string, string>>; gym: { start: number; end: number } | null; bedtime: string };
/** When a supplement is due, the meal its macros count toward, and whether a rest day moved it (pre/post with no gym). */
export type Timing = { at: number; meal: string; restDay: boolean };

const DEFAULT_TIME: Record<string, string> = { breakfast: '08:00', lunch: '13:00', dinner: '19:30' }; // as MEALS in nutrition.ts
const PRE_MIN = 30;

const atTime = (day: Date, hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
};

/**
 * The time `anchor` means on `day`. Meals use the planned time (else the usual one); "before the workout" is 30 min before the gym
 * slot (or the planned pre-workout meal), "after" right when it ends. With no gym that day, pre falls back to lunch and post to
 * dinner, so a daily supplement like creatine still gets taken. "Before bed" uses the bedtime setting; "time" the fixed time.
 */
export function anchorTime(anchor: string, fixed: string | null, day: Date, plan: DayPlan): Timing {
  const meal = (m: string) => atTime(day, plan.meals[m] ?? DEFAULT_TIME[m]);
  switch (anchor) {
    case 'pre':
      if (plan.gym) return { at: plan.meals.pre ? atTime(day, plan.meals.pre) : plan.gym.start - PRE_MIN * 60000, meal: 'pre', restDay: false };
      return { at: meal('lunch'), meal: 'lunch', restDay: true };
    case 'post':
      if (plan.gym) return { at: plan.gym.end, meal: 'post', restDay: false };
      return { at: meal('dinner'), meal: 'dinner', restDay: true };
    case 'bedtime':
      return { at: atTime(day, plan.bedtime), meal: 'snacks', restDay: false };
    case 'time':
      return { at: atTime(day, fixed ?? '09:00'), meal: 'snacks', restDay: false };
    default:
      return { at: meal(anchor), meal: anchor, restDay: false };
  }
}

/** Days in a row with everything due taken, newest first. Today counts once complete but never breaks it; days with nothing due are skipped. */
export function streak(days: { due: number; taken: number }[]) {
  let n = 0;
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (!d.due) continue;
    if (d.taken >= d.due) n++;
    else if (i > 0) break;
  }
  return n;
}

const TITLE: Record<string, string> = {
  breakfast: 'With breakfast',
  lunch: 'With lunch',
  pre: 'Before your workout',
  post: 'After your workout',
  dinner: 'With dinner',
  bedtime: 'Before bed',
};

/** One reminder per time that lists everything due then and not taken yet: "Creatine 5 g · Protein powder 30 g". */
export function reminderGroups(items: { at: number; anchor: string; name: string; dose: string; taken: boolean }[]) {
  const by = new Map<number, typeof items>();
  for (const i of items.filter((x) => !x.taken)) by.set(i.at, [...(by.get(i.at) ?? []), i]);
  return [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([at, list]) => {
      const anchors = new Set(list.map((i) => i.anchor));
      const one = anchors.size === 1 ? TITLE[list[0].anchor] : undefined;
      return { at, title: one ?? 'Supplements', body: list.map((i) => `${i.name} ${i.dose}`).join(' · ') };
    });
}
