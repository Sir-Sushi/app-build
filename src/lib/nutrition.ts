// Nutrition math: targets (Mifflin-St Jeor), portion scaling, Open Food Facts parsing, adaptive TDEE. Pure, checked in scripts/selfcheck.ts.

export const MEALS = [
  { id: 'breakfast', label: 'Breakfast', time: '08:00' },
  { id: 'pre', label: 'Pre-workout', time: '11:00' },
  { id: 'lunch', label: 'Lunch', time: '13:00' },
  { id: 'snacks', label: 'Snacks', time: '16:00' },
  { id: 'post', label: 'Post-workout', time: '18:00' },
  { id: 'dinner', label: 'Dinner', time: '19:30' },
] as const;
export type MealId = (typeof MEALS)[number]['id'];
export const mealLabel = (id: string) => MEALS.find((m) => m.id === id)?.label ?? id;

export const ACTIVITY = [
  { factor: 1.2, label: 'Sitting most of the day' },
  { factor: 1.375, label: 'Light (training 1–3×/week)' },
  { factor: 1.55, label: 'Moderate (training 3–5×/week)' },
  { factor: 1.725, label: 'High (hard training 6–7×/week)' },
  { factor: 1.9, label: 'Very high (physical job + training)' },
];

export const KCAL_PER_KG = 7700; // energy in 1 kg of body weight change (rule of thumb)

/** Nutrients per 100 g (foods) or absolute (log entries). Optional ones are null when the source doesn't give them. */
export type Nutrients = { kcal: number; protein: number; carbs: number; fat: number; fibre: number | null; sugar: number | null; salt: number | null };
export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: null, sugar: null, salt: null };

export type Profile = { sex: 'male' | 'female'; age: number; heightCm: number; weightKg: number; activity: number; kgPerWeek: number };
export type Targets = { kcal: number; protein: number; carbs: number; fat: number };

export const bmr = (p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'weightKg'>) => 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
export const tdee = (p: Profile) => bmr(p) * p.activity;

/** Calories = burn + the weekly gain spread over 7 days; protein 2 g/kg, fat 25 % of kcal, the rest carbs. */
export function targetsFor(p: Profile, burn = tdee(p)): Targets {
  return macrosFor(Math.round(burn + (p.kgPerWeek * KCAL_PER_KG) / 7), p.weightKg);
}
export function macrosFor(kcal: number, weightKg: number): Targets {
  const protein = Math.round(2 * weightKg);
  const fat = Math.round((kcal * 0.25) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, carbs, fat };
}

const opt = (v: number | null, f: number) => (v == null ? null : v * f);
/** A food's per-100 g values scaled to a portion in grams. */
export function scale(per100: Nutrients, grams: number): Nutrients {
  const f = grams / 100;
  return { kcal: per100.kcal * f, protein: per100.protein * f, carbs: per100.carbs * f, fat: per100.fat * f, fibre: opt(per100.fibre, f), sugar: opt(per100.sugar, f), salt: opt(per100.salt, f) };
}

const addOpt = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
export function sum(list: Nutrients[]): Nutrients {
  return list.reduce(
    (t, n) => ({ kcal: t.kcal + n.kcal, protein: t.protein + n.protein, carbs: t.carbs + n.carbs, fat: t.fat + n.fat, fibre: addOpt(t.fibre, n.fibre), sugar: addOpt(t.sugar, n.sugar), salt: addOpt(t.salt, n.salt) }),
    ZERO,
  );
}

/** Recipe: ingredients (absolute) → per 100 g of the cooked total. `totalG` overrides the summed raw weight (e.g. water lost when cooking). */
export function per100Of(parts: Nutrients[], totalG: number): Nutrients {
  return scale(sum(parts), 10000 / totalG); // scale() multiplies by grams / 100
}

/** An Open Food Facts product (v2 product API or search-a-licious hit) → our food fields, or null without usable kcal. */
export type OffProduct = {
  code?: string;
  product_name?: string;
  brands?: string | string[];
  serving_quantity?: number | string;
  serving_size?: string;
  nutriments?: Record<string, number | string | undefined>;
};
export type ParsedFood = Nutrients & { barcode: string; name: string; brand: string | null; serving_g: number | null; serving_label: string | null };
export function parseOff(p: OffProduct): ParsedFood | null {
  const n = p.nutriments ?? {};
  const num = (k: string) => {
    const v = Number(n[k]);
    return Number.isFinite(v) && n[k] !== '' && n[k] != null ? v : null;
  };
  const kj = num('energy-kj_100g') ?? (n.energy_unit === 'kcal' ? null : num('energy_100g'));
  const kcal = num('energy-kcal_100g') ?? (kj != null ? kj / 4.184 : null);
  const name = p.product_name?.trim();
  if (kcal == null || !name || !p.code) return null;
  const brand = Array.isArray(p.brands) ? p.brands[0] : p.brands?.split(',')[0];
  const serving = Number(p.serving_quantity);
  return {
    barcode: p.code,
    name,
    brand: brand?.trim() || null,
    kcal,
    protein: num('proteins_100g') ?? 0,
    carbs: num('carbohydrates_100g') ?? 0,
    fat: num('fat_100g') ?? 0,
    fibre: num('fiber_100g'),
    sugar: num('sugars_100g'),
    salt: num('salt_100g') ?? (num('sodium_100g') != null ? num('sodium_100g')! * 2.5 : null),
    serving_g: Number.isFinite(serving) && serving > 0 ? serving : null,
    serving_label: p.serving_size?.trim() || null,
  };
}

/**
 * Real daily burn from what you ate and how your weight moved (MacroFactor-style):
 * burn = average intake − weight slope × 7700 kcal/kg. Needs ≥ 7 logged days and ≥ 2 weigh-ins inside the window.
 * `days`: total kcal per logged day; `weights`: weigh-ins; dates as YYYY-MM-DD.
 */
export function adaptiveTdee(days: { date: string; kcal: number }[], weights: { date: string; kg: number }[]): number | null {
  const logged = days.filter((d) => d.kcal > 0);
  if (logged.length < 7 || weights.length < 2) return null;
  const avg = logged.reduce((s, d) => s + d.kcal, 0) / logged.length;
  // least-squares slope of weight over time (kg per day), so one noisy weigh-in doesn't swing it
  const xs = weights.map((w) => Date.parse(w.date) / 86400000);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = weights.reduce((a, w) => a + w.kg, 0) / weights.length;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (!den) return null;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (weights[i].kg - my), 0) / den;
  return Math.round(avg - slope * KCAL_PER_KG);
}

/** Rounds for display: kcal whole, grams to 1 decimal under 10. */
export const fmtG = (g: number) => (Math.abs(g) < 10 ? String(Math.round(g * 10) / 10) : String(Math.round(g)));

// ---------- statistics ----------

export type DayRow = { date: string; meal: string; kcal: number; protein: number; carbs: number; fat: number };
export type Macro = 'kcal' | 'protein' | 'carbs' | 'fat';

/** One value per date in `dates` (in that order), summed over one meal or all of them; a date with nothing logged is 0. */
export function dailySeries(rows: DayRow[], dates: string[], key: Macro, meal?: string) {
  const by = new Map(dates.map((d) => [d, 0]));
  for (const r of rows) if ((!meal || r.meal === meal) && by.has(r.date)) by.set(r.date, by.get(r.date)! + r[key]);
  return dates.map((d) => by.get(d)!);
}

/** Average over the days with something logged: a day you didn't log isn't a day you ate nothing. */
export function avgLogged(values: number[]) {
  const v = values.filter((x) => x > 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
