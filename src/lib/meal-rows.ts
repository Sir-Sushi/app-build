// The rows of Food's Meals panel (plan and diary in one), worked out from the day's logs and the scheduler's meal times.
// Pure (no app imports at run time), checked in scripts/selfcheck.ts.
import { MEALS, sum, type Nutrients } from './nutrition.ts';
import { MEAL_GRACE_MIN } from './schedule.ts';

type Log = Nutrients & { meal: string; planned: number; time: string | null };
type Slot = { meal: string; time: string; kcal: number; protein: number };

/**
 * eaten: everything in it is logged · planned: has food to confirm · aim: only a time and an amount · skipped: an aim nobody
 * logged within the grace hour (the later meals took over its share) · empty: not in the plan, nothing logged.
 */
export type MealState = 'eaten' | 'planned' | 'aim' | 'skipped' | 'empty';
export type MealRow<L> = { meal: string; label: string; time: string | null; state: MealState; next: boolean; foods: L[]; kcal: number; protein: number };

/**
 * One row per meal, in the order of the day. `slots`: the day's meal times and aims. `open`: meals still to eat although something
 * is logged in them (a supplement's shake). `next` is the meal to eat now, only today. Without any plan a meal keeps its usual place.
 */
export function mealRows<L extends Log>(date: string, today: string, now: number, logs: L[], slots: Slot[], open: string[]) {
  const at = (time: string) => new Date(`${date}T${time}`).getTime();
  const past = (time: string | null) => date < today || (time != null && at(time) <= now - MEAL_GRACE_MIN * 60000);
  const rows = MEALS.map((m) => {
    const foods = logs.filter((l) => l.meal === m.id);
    const planned = foods.filter((l) => l.planned);
    const slot = slots.find((s) => s.meal === m.id);
    const time = planned[0]?.time ?? slot?.time ?? null;
    const aim = slot && (!foods.length || open.includes(m.id));
    const state: MealState = planned.length ? 'planned' : aim ? (past(time) ? 'skipped' : 'aim') : foods.length ? 'eaten' : 'empty';
    const n = state === 'aim' ? slot! : sum(foods);
    return { meal: m.id as string, label: m.label as string, time, state, next: false, foods, kcal: n.kcal, protein: n.protein, sort: time ?? m.time };
  }).sort((a, b) => a.sort.localeCompare(b.sort)); // stable: ties keep the usual order
  const toEat = rows.filter((r) => (r.state === 'planned' || r.state === 'aim') && !past(r.time));
  const next = date === today ? toEat[0] : undefined;
  return {
    rows: rows.map(({ sort: _, ...r }): MealRow<L> => ({ ...r, next: r.meal === next?.meal })),
    toEat: { meals: toEat.length, kcal: toEat.reduce((s, r) => s + (r.state === 'planned' ? sum(r.foods.filter((f) => f.planned)).kcal : r.kcal), 0) },
  };
}
