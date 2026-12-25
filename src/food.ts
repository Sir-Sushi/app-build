import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting, setSetting } from '@/db';
import { addDays, ymd } from '@/lib/dates';
import { adaptiveTdee, macrosFor, MEALS, parseOff, per100Of, scale, sum, type Nutrients, type OffProduct, type ParsedFood, type Profile, type Targets, type DayRow } from '@/lib/nutrition';

export type Food = Nutrients & { id: number; barcode: string | null; name: string; brand: string | null; source: 'off' | 'custom' | 'recipe'; serving_g: number | null; serving_label: string | null; servings: number | null };
export type FoodLog = Nutrients & { id: number; date: string; meal: string; food_id: number | null; name: string; grams: number | null; planned: number; time: string | null; auto: number | null };
export type SavedMeal = { id: number; name: string; items: number; kcal: number };

const N = 'kcal, protein, carbs, fat, fibre, sugar, salt';
const nVals = (n: Nutrients) => [n.kcal, n.protein, n.carbs, n.fat, n.fibre, n.sugar, n.salt] as const;

// ---------- goal ----------

export const getProfile = (db: SQLiteDatabase) => getSetting<Profile | null>(db, 'nutrition_profile', null);
export const getTargets = (db: SQLiteDatabase) => getSetting<Targets | null>(db, 'nutrition_targets', null);
export async function saveGoal(db: SQLiteDatabase, profile: Profile, targets: Targets) {
  await setSetting(db, 'nutrition_profile', profile);
  await setSetting(db, 'nutrition_targets', targets);
}
export const latestWeight = (db: SQLiteDatabase) =>
  db.getFirstAsync<{ value: number; date: string }>("SELECT value, date FROM body_logs WHERE kind='weight' ORDER BY date DESC, id DESC LIMIT 1");

/**
 * Adaptive burn estimate from the last 28 days (intake + weight trend) and the target it suggests.
 * Null while there's too little data, or when it's within 100 kcal of the current target.
 */
export async function adaptiveSuggestion(db: SQLiteDatabase, profile: Profile, current: Targets) {
  const from = ymd(addDays(new Date(), -28));
  const today = ymd(new Date());
  const [days, weights] = await Promise.all([
    // today is still being eaten, so it's left out
    db.getAllAsync<{ date: string; kcal: number }>('SELECT date, SUM(kcal) AS kcal FROM food_logs WHERE planned=0 AND date>=? AND date<? GROUP BY date', from, today),
    db.getAllAsync<{ date: string; kg: number }>("SELECT date, value AS kg FROM body_logs WHERE kind='weight' AND date>=? ORDER BY date", from),
  ]);
  const burn = adaptiveTdee(days, weights);
  if (burn == null) return null;
  const targets = macrosFor(Math.round(burn + (profile.kgPerWeek * 7700) / 7), weights[weights.length - 1].kg);
  return Math.abs(targets.kcal - current.kcal) < 100 ? null : { burn, targets, days: days.length };
}

// ---------- foods ----------

export const getFood = (db: SQLiteDatabase, id: number) => db.getFirstAsync<Food>('SELECT * FROM foods WHERE id=?', id);

/** Caches an Open Food Facts product (updates it if already cached). Returns its id. */
export async function cacheOff(db: SQLiteDatabase, f: ParsedFood) {
  await db.runAsync(
    `INSERT INTO foods (barcode, name, brand, source, ${N}, serving_g, serving_label) VALUES (?,?,?, 'off', ?,?,?,?,?,?,?, ?,?)
     ON CONFLICT(barcode) DO UPDATE SET name=excluded.name, brand=excluded.brand, kcal=excluded.kcal, protein=excluded.protein, carbs=excluded.carbs, fat=excluded.fat,
       fibre=excluded.fibre, sugar=excluded.sugar, salt=excluded.salt, serving_g=excluded.serving_g, serving_label=excluded.serving_label`,
    f.barcode, f.name, f.brand, ...nVals(f), f.serving_g, f.serving_label,
  );
  return (await db.getFirstAsync<{ id: number }>('SELECT id FROM foods WHERE barcode=?', f.barcode))!.id;
}

export async function saveCustomFood(db: SQLiteDatabase, f: Nutrients & { id?: number; name: string; brand: string | null; barcode: string | null; serving_g: number | null }) {
  const label = f.serving_g ? `1 serving (${f.serving_g} g)` : null;
  if (f.id) {
    await db.runAsync(`UPDATE foods SET name=?, brand=?, kcal=?, protein=?, carbs=?, fat=?, fibre=?, sugar=?, salt=?, serving_g=?, serving_label=? WHERE id=?`, f.name, f.brand, ...nVals(f), f.serving_g, label, f.id);
    return f.id;
  }
  const r = await db.runAsync(`INSERT INTO foods (barcode, name, brand, source, ${N}, serving_g, serving_label) VALUES (?,?,?, 'custom', ?,?,?,?,?,?,?, ?,?)`, f.barcode, f.name, f.brand, ...nVals(f), f.serving_g, label);
  return r.lastInsertRowId;
}
export const deleteFood = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM foods WHERE id=?', id);

export type FoodHit = Food & { uses: number; last: string | null };
/** Local foods (cache, custom, recipes): with no query your most used and most recent first; otherwise matches, most used first. */
export function searchLocal(db: SQLiteDatabase, q: string) {
  const words = q.trim().split(/\s+/).filter(Boolean);
  const where = words.map(() => "(f.name || ' ' || IFNULL(f.brand,'')) LIKE ?").join(' AND ');
  return db.getAllAsync<FoodHit>(
    `SELECT f.*, COUNT(l.id) AS uses, MAX(l.created_at) AS last FROM foods f LEFT JOIN food_logs l ON l.food_id = f.id
     ${where ? `WHERE ${where}` : ''} GROUP BY f.id
     ${words.length ? '' : "HAVING uses > 0 OR f.source != 'off'"}
     ORDER BY uses DESC, last DESC, f.name LIMIT 60`,
    ...words.map((w) => `%${w}%`),
  );
}

const OFF_HEADERS = { 'User-Agent': 'AIOPlanner/1.0 (personal iOS app)' }; // Open Food Facts asks every app to identify itself
const OFF_FIELDS = 'code,product_name,brands,nutriments,serving_size,serving_quantity';

/** Searches Open Food Facts online and caches every usable hit, so it's there offline next time. Their limit is ~10 searches/min, so call it on submit, not per keystroke. */
export async function searchOff(db: SQLiteDatabase, q: string) {
  const res = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=25&fields=${OFF_FIELDS}`, { headers: OFF_HEADERS });
  if (!res.ok) throw new Error(`Open Food Facts: ${res.status}`);
  const json = (await res.json()) as { hits?: OffProduct[] };
  const ids: number[] = [];
  for (const p of json.hits ?? []) {
    const f = parseOff(p);
    if (f) ids.push(await cacheOff(db, f));
  }
  if (!ids.length) return [];
  return db.getAllAsync<Food>(`SELECT * FROM foods WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
}

/** A scanned barcode: from the cache, else Open Food Facts (then cached). Null if unknown or without nutrition values. */
export async function foodByBarcode(db: SQLiteDatabase, code: string) {
  const cached = await db.getFirstAsync<Food>('SELECT * FROM foods WHERE barcode=?', code);
  if (cached) return cached;
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}?fields=${OFF_FIELDS}`, { headers: OFF_HEADERS });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts: ${res.status}`);
  const json = (await res.json()) as { status?: number; product?: OffProduct };
  const f = json.status === 1 && json.product ? parseOff({ ...json.product, code }) : null;
  return f ? getFood(db, await cacheOff(db, f)) : null;
}

// ---------- diary ----------

export const dayLogs = (db: SQLiteDatabase, date: string) => db.getAllAsync<FoodLog>('SELECT * FROM food_logs WHERE date=? ORDER BY id', date);
export const getLog = (db: SQLiteDatabase, id: number) => db.getFirstAsync<FoodLog>('SELECT * FROM food_logs WHERE id=?', id);
export const mealTime = (meal: string) => MEALS.find((m) => m.id === meal)?.time ?? '12:00';

function insertLog(db: SQLiteDatabase, date: string, meal: string, foodId: number | null, name: string, grams: number | null, n: Nutrients, planned: boolean) {
  return db.runAsync(
    `INSERT INTO food_logs (date, meal, food_id, name, grams, ${N}, planned, time, created_at) VALUES (?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?)`,
    date, meal, foodId, name, grams, ...nVals(n), planned ? 1 : 0, planned ? mealTime(meal) : null, new Date().toISOString(),
  );
}

export const logFood = (db: SQLiteDatabase, food: Food, grams: number, date: string, meal: string, planned = false) =>
  insertLog(db, date, meal, food.id, food.brand ? `${food.name} · ${food.brand}` : food.name, grams, scale(food, grams), planned);

/** Logs a food that isn't in the database (an AI photo estimate): its own name, grams and nutrients. */
/** A food the scheduler planned (auto = 1, so it may replace it): `grams` of `food` at `time` (HH:MM). */
export const planAutoFood = (db: SQLiteDatabase, date: string, meal: string, time: string, food: Food, grams: number) =>
  db.runAsync(
    `INSERT INTO food_logs (date, meal, food_id, name, grams, ${N}, planned, time, created_at, auto) VALUES (?,?,?,?,?, ?,?,?,?,?,?,?, 1,?,?, 1)`,
    date, meal, food.id, food.brand ? `${food.name} · ${food.brand}` : food.name, grams, ...nVals(scale(food, grams)), time, new Date().toISOString(),
  );

/** A new portion and time for a food the scheduler planned. Keeps the row, so an open confirm screen still points at it; one that was
 * eaten or edited meanwhile stays as it is. */
export const replanAutoFood = (db: SQLiteDatabase, id: number, time: string, food: Food, grams: number) =>
  db.runAsync(
    'UPDATE food_logs SET time=?, grams=?, kcal=?, protein=?, carbs=?, fat=?, fibre=?, sugar=?, salt=? WHERE id=? AND planned=1 AND auto=1',
    time, grams, ...nVals(scale(food, grams)), id,
  );
/** Removes foods the scheduler planned, except ones eaten or edited meanwhile. */
export const dropAutoFoods = (db: SQLiteDatabase, ids: number[]) => db.runAsync(`DELETE FROM food_logs WHERE planned=1 AND auto=1 AND id IN (${ids.join(',')})`);

export const logLoose = (db: SQLiteDatabase, date: string, meal: string, name: string, grams: number | null, n: Nutrients) => insertLog(db, date, meal, null, name, grams, n, false);
export const quickAdd = (db: SQLiteDatabase, date: string, meal: string, name: string, n: Nutrients) => insertLog(db, date, meal, null, name, null, n, false);

/** New portion (and meal) for an entry; values scale from its own snapshot. `eaten` confirms a planned entry. */
export async function updateLog(db: SQLiteDatabase, log: FoodLog, grams: number | null, meal: string, eaten: boolean) {
  const n = grams != null && log.grams ? scale(log, (grams / log.grams) * 100) : log; // scale() multiplies by its 2nd arg / 100
  await db.runAsync(
    `UPDATE food_logs SET grams=?, meal=?, kcal=?, protein=?, carbs=?, fat=?, fibre=?, sugar=?, salt=?, planned=?, time=?, auto=NULL WHERE id=?`, // touched by hand: the scheduler leaves it alone
    grams ?? log.grams, meal, ...nVals(n), eaten ? 0 : log.planned, eaten ? null : log.time, log.id,
  );
}
/** Puts a planned entry back as it was before it was confirmed (undo). */
export const restorePlanned = (db: SQLiteDatabase, l: FoodLog) => db.runAsync('UPDATE food_logs SET planned=1, time=?, auto=? WHERE id=?', l.time, l.auto, l.id);
export const deleteLog = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM food_logs WHERE id=?', id);

/** Copies a meal's entries (eaten or planned) from one day to another; they land as eaten unless `planned`. */
export async function copyMeal(db: SQLiteDatabase, from: string, meal: string, to: string, toMeal: string, planned = false) {
  const rows = (await dayLogs(db, from)).filter((l) => l.meal === meal);
  for (const l of rows) await insertLog(db, to, toMeal, l.food_id, l.name, l.grams, l, planned);
  return rows.length;
}

/** A meal the scheduler timed, with its share of the day's goal (settings key below, per date). */
export type MealPlanSlot = { meal: string; time: string; kcal: number; protein: number; carbs: number; fat: number };
export const MEAL_SLOTS_KEY = 'meal_slots';
export const mealSlots = async (db: SQLiteDatabase, date: string) => (await getSetting<Record<string, MealPlanSlot[]>>(db, MEAL_SLOTS_KEY, {}))[date] ?? [];

/** Planned meals of a day for Today: one entry per meal, at its time; a timed meal with no food yet has no items and its aim. */
export async function plannedMeals(db: SQLiteDatabase, date: string) {
  const [rows, eaten, slots] = await Promise.all([
    db.getAllAsync<FoodLog>('SELECT * FROM food_logs WHERE date=? AND planned=1 ORDER BY time, id', date),
    // a supplement's food (a shake) doesn't count as having eaten the meal
    db.getAllAsync<{ meal: string }>('SELECT DISTINCT meal FROM food_logs WHERE date=? AND planned=0 AND id NOT IN (SELECT food_log_id FROM supplement_logs WHERE food_log_id IS NOT NULL)', date),
    mealSlots(db, date),
  ]);
  const byMeal = new Map<string, FoodLog[]>();
  for (const r of rows) byMeal.set(r.meal, [...(byMeal.get(r.meal) ?? []), r]);
  const planned = [...byMeal.entries()].map(([meal, items]) => ({ meal, time: items[0].time ?? mealTime(meal), items, kcal: sum(items).kcal, aim: null as MealPlanSlot | null }));
  const open = slots.filter((s) => !byMeal.has(s.meal) && !eaten.some((e) => e.meal === s.meal));
  return [...planned, ...open.map((s) => ({ meal: s.meal, time: s.time, items: [] as FoodLog[], kcal: s.kcal, aim: s }))].sort((a, b) => a.time.localeCompare(b.time));
}

// ---------- saved meals ----------

export const savedMeals = (db: SQLiteDatabase) =>
  db.getAllAsync<SavedMeal>('SELECT m.id, m.name, COUNT(i.id) AS items, IFNULL(SUM(i.kcal),0) AS kcal FROM saved_meals m LEFT JOIN saved_meal_items i ON i.meal_id=m.id GROUP BY m.id ORDER BY m.name');

export async function saveMeal(db: SQLiteDatabase, name: string, logs: FoodLog[]) {
  await db.withTransactionAsync(async () => {
    const { lastInsertRowId: id } = await db.runAsync('INSERT INTO saved_meals (name) VALUES (?)', name);
    for (const l of logs)
      await db.runAsync(`INSERT INTO saved_meal_items (meal_id, food_id, name, grams, ${N}) VALUES (?,?,?,?, ?,?,?,?,?,?,?)`, id, l.food_id, l.name, l.grams, ...nVals(l));
  });
}

export async function logSavedMeal(db: SQLiteDatabase, mealId: number, date: string, meal: string, planned = false) {
  const items = await db.getAllAsync<FoodLog>('SELECT * FROM saved_meal_items WHERE meal_id=? ORDER BY id', mealId);
  for (const i of items) await insertLog(db, date, meal, i.food_id, i.name, i.grams, i, planned);
}
export const deleteSavedMeal = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM saved_meals WHERE id=?', id);

// ---------- recipes ----------

export type RecipeItem = { food: Food; grams: number };
export async function getRecipeItems(db: SQLiteDatabase, recipeId: number): Promise<RecipeItem[]> {
  const rows = await db.getAllAsync<Food & { grams: number }>('SELECT f.*, r.grams FROM recipe_items r JOIN foods f ON f.id = r.food_id WHERE r.recipe_id=? ORDER BY r.id', recipeId);
  return rows.map(({ grams, ...food }) => ({ food, grams }));
}

/** Saves a recipe as a food (per 100 g of the whole pot, one serving = pot / servings) plus its ingredient list. */
export async function saveRecipe(db: SQLiteDatabase, r: { id?: number; name: string; servings: number; items: RecipeItem[] }) {
  const totalG = r.items.reduce((s, i) => s + i.grams, 0);
  const per100 = per100Of(r.items.map((i) => scale(i.food, i.grams)), totalG);
  const servingG = Math.round((totalG / r.servings) * 10) / 10;
  let id = r.id;
  await db.withTransactionAsync(async () => {
    if (id) await db.runAsync(`UPDATE foods SET name=?, kcal=?, protein=?, carbs=?, fat=?, fibre=?, sugar=?, salt=?, serving_g=?, serving_label='1 serving', servings=? WHERE id=?`, r.name, ...nVals(per100), servingG, r.servings, id);
    else id = (await db.runAsync(`INSERT INTO foods (name, source, ${N}, serving_g, serving_label, servings) VALUES (?, 'recipe', ?,?,?,?,?,?,?, ?, '1 serving', ?)`, r.name, ...nVals(per100), servingG, r.servings)).lastInsertRowId;
    await db.runAsync('DELETE FROM recipe_items WHERE recipe_id=?', id);
    for (const i of r.items) await db.runAsync('INSERT INTO recipe_items (recipe_id, food_id, grams) VALUES (?,?,?)', id, i.food.id, i.grams);
  });
  return id!;
}

// ---------- water ----------

/** One glass: a tap on the gauge or on the widget. */
export const CUP_ML = 250;
export const waterOn = async (db: SQLiteDatabase, date: string) => (await db.getFirstAsync<{ ml: number }>('SELECT IFNULL(SUM(ml),0) AS ml FROM water_logs WHERE date=?', date))?.ml ?? 0;
/** Sets the day's water total (the gauge works in totals, so one row per day). */
export async function setWater(db: SQLiteDatabase, date: string, ml: number) {
  await db.runAsync('DELETE FROM water_logs WHERE date=?', date);
  if (ml > 0) await db.runAsync('INSERT INTO water_logs (date, ml) VALUES (?,?)', date, ml);
}
export const getWaterGoal = (db: SQLiteDatabase) => getSetting<number>(db, 'water_goal_ml', 3000);
export const setWaterGoal = (db: SQLiteDatabase, ml: number) => setSetting(db, 'water_goal_ml', ml);

// ---------- statistics ----------

/** Eaten (not planned) totals per day and meal, from `from` to `to` (YYYY-MM-DD, inclusive). */
export const mealTotals = (db: SQLiteDatabase, from: string, to: string) =>
  db.getAllAsync<DayRow>(
    'SELECT date, meal, SUM(kcal) AS kcal, SUM(protein) AS protein, SUM(carbs) AS carbs, SUM(fat) AS fat FROM food_logs WHERE planned=0 AND date>=? AND date<=? GROUP BY date, meal',
    from, to,
  );

// ---------- AI photo estimate ----------

// shortcut: the key sits in the app's SQLite settings (sandboxed, not the Keychain); move it to expo-secure-store with the next native build.
export const getAiKey = (db: SQLiteDatabase) => getSetting<string | null>(db, 'gemini_key', null);
export const setAiKey = (db: SQLiteDatabase, key: string | null) => setSetting(db, 'gemini_key', key);
