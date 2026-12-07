// Meal planning (part of smart scheduling): today's and tomorrow's meals, timed around school and the gym, each with its share of
// the kcal and macro goal. Once you've logged enough different foods, it also suggests what to eat from foods you usually eat. Gemini picks which of your foods go together (once per meal;
// the choice is kept); portions are computed exactly (src/lib/schedule.ts). Only replaces what it planned itself
// (food_logs.auto = 1); a meal with anything eaten or planned by hand is left alone and counts toward the day.
import type { SQLiteDatabase } from 'expo-sqlite';
import { askGemini } from '@/ai';
import { getSetting, setSetting } from '@/db';
import { dayLogs, getAiKey, getTargets, MEAL_SLOTS_KEY, planAutoFood, type Food, type MealPlanSlot } from '@/food';
import { addDays, fmtTime, ymd } from '@/lib/dates';
import { mealLabel, sum } from '@/lib/nutrition';
import { MEAL_WEIGHT, mealTimes, portions, type Macros, type Span } from '@/lib/schedule';

const MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const;
const PICK = 3; // foods per meal without AI
const MIN_FOODS = 8; // different foods logged in 60 days before it suggests what to eat
type Usual = Food & { meals: string[]; n: number };
type Plan = { date: string; meal: string; at: number; target: Macros; foods: number[] };

const SCHEMA = {
  type: 'object',
  required: ['meals'],
  properties: { meals: { type: 'array', items: { type: 'object', required: ['n', 'foods'], properties: { n: { type: 'integer' }, foods: { type: 'array', items: { type: 'integer' } } } } } },
};

/** Gemini picks 2–4 of the usual foods per meal; no key or offline → the foods most eaten at that meal. */
async function pick(db: SQLiteDatabase, usual: Usual[], plans: Plan[]) {
  const fallback = (p: Plan) => {
    const at = usual.filter((f) => f.meals.includes(p.meal));
    return (at.length ? at : usual).slice(0, PICK).map((f) => f.id);
  };
  const key = await getAiKey(db);
  if (!key) return plans.forEach((p) => (p.foods = fallback(p)));
  const foods = usual
    .map((f, i) => `${i + 1}. ${f.name}${f.brand ? ` (${f.brand})` : ''} | per 100 g: ${Math.round(f.kcal)} kcal, ${Math.round(f.protein)} g protein, ${Math.round(f.carbs)} g carbs, ${Math.round(f.fat)} g fat | usually: ${f.meals.map(mealLabel).join(', ')}`)
    .join('\n');
  const meals = plans
    .map((p, i) => `${i + 1}. ${mealLabel(p.meal)}, ${new Date(p.at).toLocaleDateString('en-GB', { weekday: 'long' })} ${fmtTime(new Date(p.at))} | target ${MACROS.map((k) => `${Math.round(p.target[k])}${k === 'kcal' ? ' kcal' : ` g ${k}`}`).join(', ')}`)
    .join('\n');
  try {
    const out = await askGemini<{ meals: { n: number; foods: number[] }[] }>(
      key,
      [
        {
          type: 'text',
          text: `Plan meals for a student who lifts weights, using only foods they usually eat.
For each numbered meal pick 2 to 4 foods by number that make a normal meal for that time of day and can reach its target together (usually a protein source plus a carb source, maybe a fat or a fruit/vegetable). Prefer foods they usually eat at that meal. Pre-workout: light, carbs. Post-workout: protein and carbs. Vary breakfast, lunch and dinner between the two days.
Portions are worked out later, so ignore amounts.

Foods:
${foods}

Meals:
${meals}`,
        },
      ],
      SCHEMA,
    );
    for (const r of out.meals ?? []) {
      const p = plans[r.n - 1];
      const ids = (r.foods ?? []).map((n) => usual[n - 1]?.id).filter((id): id is number => id != null);
      if (p && ids.length) p.foods = [...new Set(ids)].slice(0, 4);
    }
  } catch (e) {
    console.log(`[meals] AI pick skipped: ${String(e)}`);
  }
  for (const p of plans) if (!p.foods.length) p.foods = fallback(p);
}

/**
 * Plans today's (what's still ahead) and tomorrow's meals. `lessons(d)` and `gym(d)` give each day's lessons and gym slot.
 * Returns true when it changed something.
 */
export async function planMeals(db: SQLiteDatabase, days: Date[], lessons: (d: Date) => Span[], gym: (d: Date) => Span | null, now: number) {
  const goal = await getTargets(db);
  if (!goal) return __DEV__ && console.log('[meals] no nutrition goal'), false; // no nutrition goal set up yet
  const rows = await db.getAllAsync<Food & { meal: string; n: number }>(
    'SELECT f.*, l.meal, COUNT(*) AS n FROM food_logs l JOIN foods f ON f.id = l.food_id WHERE l.planned = 0 AND l.date >= ? GROUP BY f.id, l.meal ORDER BY n DESC',
    ymd(addDays(new Date(now), -60)),
  );
  const usual = new Map<number, Usual>();
  for (const { meal, n, ...f } of rows) {
    const u = usual.get(f.id) ?? { ...f, meals: [], n: 0 };
    u.meals.push(meal);
    u.n += n;
    usual.set(f.id, u);
  }
  const list = [...usual.values()].sort((a, b) => b.n - a.n).slice(0, 40);
  const suggest = list.length >= MIN_FOODS; // fewer: only times and aims, no food suggestions yet

  const plans: Plan[] = [];
  const old: { id: number; date: string; meal: string; time: string | null; food_id: number | null; grams: number | null }[] = [];
  for (const d of days) {
    const date = ymd(d);
    const logs = await dayLogs(db, date);
    // the plan's meals already past stay as they were (the Day keeps showing them); only what's ahead is planned again
    const past = (time: string | null) => !!time && new Date(`${date}T${time}`).getTime() <= now;
    const auto = logs.filter((l) => l.planned === 1 && l.auto === 1 && !past(l.time));
    const fixed = logs.filter((l) => !(l.planned === 1 && l.auto === 1)); // eaten, or planned by hand
    old.push(...auto);
    // a ticked supplement (a shake) counts toward the day but leaves its meal open: the meal shrinks instead (decided 2026-12-08)
    const supp = new Set((await db.getAllAsync<{ id: number }>('SELECT food_log_id AS id FROM supplement_logs WHERE date = ? AND food_log_id IS NOT NULL', date)).map((r) => r.id));
    const taken = new Set(fixed.filter((l) => !supp.has(l.id)).map((l) => l.meal));
    const slots = mealTimes(d, lessons(d), gym(d));
    const ahead = slots.filter((s) => s.at > now && !taken.has(s.meal));
    const left = sum(fixed);
    const weight = ahead.reduce((s, m) => s + MEAL_WEIGHT[m.meal], 0);
    for (const s of ahead) {
      const share = MEAL_WEIGHT[s.meal] / weight;
      const target = Object.fromEntries(MACROS.map((k) => [k, Math.max(0, goal[k] - left[k]) * share])) as Macros;
      if (target.kcal < 100) continue; // the day's goal is already reached
      const before = auto.filter((l) => l.meal === s.meal && l.food_id != null && usual.has(l.food_id)).map((l) => l.food_id!);
      plans.push({ date, meal: s.meal, at: s.at, target, foods: [...new Set(before)] }); // keeps its foods; only portions and time change
    }
  }
  // when to eat, with each meal's aim (Today and Food show these even before there's enough data to suggest food)
  const slots: Record<string, MealPlanSlot[]> = {};
  const oldSlots = await getSetting<Record<string, MealPlanSlot[]>>(db, MEAL_SLOTS_KEY, {});
  for (const d of days) {
    const date = ymd(d);
    const kept = (oldSlots[date] ?? []).filter((x) => new Date(`${date}T${x.time}`).getTime() <= now && !plans.some((p) => p.date === date && p.meal === x.meal));
    if (kept.length) slots[date] = kept; // past slots keep their time and aim
  }
  for (const p of plans) (slots[p.date] ??= []).push({ meal: p.meal, time: fmtTime(new Date(p.at)), ...p.target });
  const slotsChanged = JSON.stringify(oldSlots) !== JSON.stringify(slots);
  if (slotsChanged) await setSetting(db, MEAL_SLOTS_KEY, slots);
  if (!suggest) {
    if (__DEV__) console.log(`[meals] times only (${list.length} of ${MIN_FOODS} foods logged)`, plans.map((p) => `${p.date.slice(5)} ${fmtTime(new Date(p.at))} ${p.meal}`));
    if (old.length) await db.runAsync(`DELETE FROM food_logs WHERE id IN (${old.map((o) => o.id).join(',')})`);
    return slotsChanged || old.length > 0;
  }
  const unpicked = plans.filter((p) => !p.foods.length);
  if (unpicked.length) await pick(db, list, unpicked);

  const next = plans.flatMap((p) => {
    const foods = p.foods.map((id) => usual.get(id)!);
    const grams = portions(foods, p.target);
    return foods.map((food, i) => ({ date: p.date, meal: p.meal, time: fmtTime(new Date(p.at)), food, grams: grams[i] })).filter((x) => x.grams > 0);
  });
  const sig = (x: { date: string; meal: string; time: string | null; food_id: number | null; grams: number | null }) => `${x.date}|${x.meal}|${x.time}|${x.food_id}|${x.grams}`;
  const same = old.map(sig).sort().join() === next.map((x) => sig({ ...x, food_id: x.food.id })).sort().join();
  if (__DEV__) console.log('[meals]', same ? 'unchanged' : next.map((x) => `${x.date.slice(5)} ${x.time} ${x.meal}: ${x.grams} g ${x.food.name}`));
  if (same) return slotsChanged;
  await db.withTransactionAsync(async () => {
    for (const o of old) await db.runAsync('DELETE FROM food_logs WHERE id = ?', o.id);
    for (const x of next) await planAutoFood(db, x.date, x.meal, x.time, x.food, x.grams);
  });
  return true;
}
