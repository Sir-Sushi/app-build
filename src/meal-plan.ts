// Meal planning (part of smart scheduling): today's and tomorrow's meals, timed around school and the gym, each with its share of
// the kcal and macro goal. Once you've logged enough different foods, it also suggests what to eat from foods you usually eat. Gemini picks which of your foods go together (once per meal;
// the choice is kept); portions are computed exactly (src/lib/schedule.ts). Only replaces what it planned itself
// (food_logs.auto = 1); a meal with anything eaten or planned by hand is left alone and counts toward the day.
import type { SQLiteDatabase } from 'expo-sqlite';
import { askGemini } from '@/ai';
import { getSetting, setSetting } from '@/db';
import { dayLogs, dropAutoFoods, getAiKey, getTargets, MEAL_SLOTS_KEY, planAutoFood, replanAutoFood, type Food, type MealPlanSlot } from '@/food';
import { addDays, fmtTime, ymd } from '@/lib/dates';
import { mealLabel } from '@/lib/nutrition';
import { MEAL_GRACE_MIN, mealTimes, openMeals, portions, type Macros, type Span } from '@/lib/schedule';

const MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const;
const PICK = 3; // foods per meal without AI
const MAX_FOODS = 4;
const MIN_FOODS = 8; // different foods logged in 60 days before it suggests what to eat
type Usual = Food & { meals: string[]; n: number };
type Plan = { date: string; meal: string; at: number; target: Macros; foods: number[] };

const SCHEMA = {
  type: 'object',
  required: ['meals'],
  properties: { meals: { type: 'array', items: { type: 'object', required: ['n', 'foods'], properties: { n: { type: 'integer' }, foods: { type: 'array', items: { type: 'integer' } } } } } },
};

/** The usual foods for a meal, most eaten first; all of them when none was ever eaten at it. */
function usualAt(usual: Usual[], meal: string) {
  const at = usual.filter((f) => f.meals.includes(meal));
  return at.length ? at : usual;
}

/** Portions for a meal's foods. When they can't bring at least 80 % of its kcal (it took over a skipped meal's share), or only one
 * is left with a portion, it gets more of the foods usually eaten at that meal. */
function fill(foods: Food[], usual: Usual[], p: Plan) {
  let grams = portions(foods, p.target);
  for (const extra of usualAt(usual, p.meal)) {
    const enough = foods.reduce((s, f, i) => s + (f.kcal * grams[i]) / 100, 0) >= p.target.kcal * 0.8 && grams.filter((g) => g > 0).length > 1;
    if (enough || foods.length >= MAX_FOODS) break;
    if (foods.some((f) => f.id === extra.id)) continue;
    foods = [...foods, extra];
    grams = portions(foods, p.target);
  }
  return foods.map((food, i) => ({ food, grams: grams[i] }));
}

/** Gemini picks 2–4 of the usual foods per meal; no key or offline → the foods most eaten at that meal. */
async function pick(db: SQLiteDatabase, usual: Usual[], plans: Plan[]) {
  const fallback = (p: Plan) => usualAt(usual, p.meal).slice(0, PICK).map((f) => f.id);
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
      if (p && ids.length) p.foods = [...new Set(ids)].slice(0, MAX_FOODS);
    }
  } catch (e) {
    console.log(`[meals] AI pick skipped: ${String(e)}`);
  }
  for (const p of plans) if (!p.foods.length) p.foods = fallback(p);
}

let queue: Promise<unknown> = Promise.resolve();
/**
 * Plans today's (what's still ahead) and tomorrow's meals. `lessons(d)` and `gym(d)` give each day's lessons and gym slot.
 * Returns true when it changed something. One at a time: two runs side by side would both add their foods.
 */
export function planMeals(...args: Parameters<typeof planOnce>) {
  const run = queue.then(() => planOnce(...args));
  queue = run.catch(() => {});
  return run;
}

async function planOnce(db: SQLiteDatabase, days: Date[], lessons: (d: Date) => Span[], gym: (d: Date) => Span | null, now: number) {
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
  const eaten = new Map<string, Set<string>>(); // the meals eaten on each day
  const old: { id: number; date: string; meal: string; time: string | null; food_id: number | null; grams: number | null }[] = [];
  for (const d of days) {
    const date = ymd(d);
    const shakes = new Set((await db.getAllAsync<{ id: number }>('SELECT food_log_id AS id FROM supplement_logs WHERE date = ? AND food_log_id IS NOT NULL', date)).map((r) => r.id));
    const logs = (await dayLogs(db, date)).map((l) => ({
      ...l,
      planned: l.planned === 1,
      auto: l.auto === 1,
      shake: shakes.has(l.id),
      at: l.planned === 1 && l.time ? new Date(`${date}T${l.time}`).getTime() : null,
    }));
    eaten.set(date, new Set(logs.filter((l) => !l.planned && !l.shake).map((l) => l.meal)));
    const { meals, replace } = openMeals(logs, mealTimes(d, lessons(d), gym(d)), goal, now);
    old.push(...replace);
    for (const m of meals) {
      if (m.target.kcal < 100) continue; // the day's goal is already reached
      const before = replace.filter((l) => l.meal === m.meal && l.food_id != null && usual.has(l.food_id)).map((l) => l.food_id!);
      plans.push({ date, ...m, foods: [...new Set(before)] }); // keeps its foods; only portions and time change
    }
  }
  // when to eat, with each meal's aim (Today and Food show these even before there's enough data to suggest food)
  const slots: Record<string, MealPlanSlot[]> = {};
  const oldSlots = await getSetting<Record<string, MealPlanSlot[]>>(db, MEAL_SLOTS_KEY, {});
  for (const d of days) {
    const date = ymd(d);
    const over = (x: MealPlanSlot) => eaten.get(date)!.has(x.meal) || new Date(`${date}T${x.time}`).getTime() <= now - MEAL_GRACE_MIN * 60000;
    const kept = (oldSlots[date] ?? []).filter((x) => over(x) && !plans.some((p) => p.date === date && p.meal === x.meal));
    if (kept.length) slots[date] = kept; // eaten and past slots keep their time and aim
  }
  for (const p of plans) (slots[p.date] ??= []).push({ meal: p.meal, time: fmtTime(new Date(p.at)), ...p.target });
  const slotsChanged = JSON.stringify(oldSlots) !== JSON.stringify(slots);
  if (slotsChanged) await setSetting(db, MEAL_SLOTS_KEY, slots);
  if (!suggest) {
    if (__DEV__) console.log(`[meals] times only (${list.length} of ${MIN_FOODS} foods logged)`, plans.map((p) => `${p.date.slice(5)} ${fmtTime(new Date(p.at))} ${p.meal}`));
    if (old.length) await dropAutoFoods(db, old.map((o) => o.id));
    return slotsChanged || old.length > 0;
  }
  const unpicked = plans.filter((p) => !p.foods.length);
  if (unpicked.length) await pick(db, list, unpicked);

  const next = plans.flatMap((p) =>
    fill(p.foods.map((id) => usual.get(id)!), list, p)
      .filter((x) => x.grams > 0)
      .map((x) => ({ date: p.date, meal: p.meal, time: fmtTime(new Date(p.at)), ...x })),
  );
  const sig = (x: { date: string; meal: string; time: string | null; food_id: number | null; grams: number | null }) => `${x.date}|${x.meal}|${x.time}|${x.food_id}|${x.grams}`;
  const same = old.map(sig).sort().join() === next.map((x) => sig({ ...x, food_id: x.food.id })).sort().join();
  if (__DEV__) console.log('[meals]', same ? 'unchanged' : next.map((x) => `${x.date.slice(5)} ${x.time} ${x.meal}: ${x.grams} g ${x.food.name}`));
  if (same) return slotsChanged;
  await db.withTransactionAsync(async () => {
    const gone = new Set(old);
    for (const x of next) {
      const row = old.find((o) => gone.has(o) && o.date === x.date && o.meal === x.meal && o.food_id === x.food.id);
      if (row) gone.delete(row);
      if (row) await replanAutoFood(db, row.id, x.time, x.food, x.grams);
      else await planAutoFood(db, x.date, x.meal, x.time, x.food, x.grams);
    }
    if (gone.size) await dropAutoFoods(db, [...gone].map((o) => o.id));
  });
  return true;
}
