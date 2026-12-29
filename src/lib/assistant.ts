// Jarvis, the pure part (no React Native), so scripts/selfcheck.ts can test it: which actions exist and whether their arguments are
// valid, what fits in the context, commands understood without the AI, and when a briefing is due. Rules: docs/research/08-assistant.md.

// ---------- what may be sent ----------

/** Kinds of data a question can carry to the AI. The user's choice is in src/assistant/store.ts. */
export const SHARES = ['plan', 'school', 'food', 'gym', 'body', 'mail'] as const;
export type Share = (typeof SHARES)[number];

// ---------- context budget ----------

/** Lines about one subject. Lines come most important first; a lower `rank` section is served first. */
export type ContextSection = { share: Share; title: string; rank: number; lines: string[] };

/** Rough and on the safe side: German and names run at about 3 characters a token. */
export const tokensOf = (s: string) => Math.ceil(s.length / 3);

/**
 * Fits the allowed sections into `budget` tokens. Every section first gets its opening line, then sections fill up by rank; what
 * doesn't fit is counted ("… 4 more"), so the model knows the list is cut. Order in the text stays as given.
 */
export function fitContext(sections: ContextSection[], allowed: readonly Share[], budget: number) {
  const open = sections.filter((s) => allowed.includes(s.share) && s.lines.length);
  const NOTE = 8; // tokens kept for a section's "… n more"
  const taken = new Map<ContextSection, number>();
  let left = budget;
  const byRank = [...open].sort((a, b) => a.rank - b.rank);
  for (const s of byRank) {
    const cost = tokensOf(`## ${s.title}\n${s.lines[0]}\n`) + NOTE;
    if (cost > left) continue;
    taken.set(s, 1);
    left -= cost;
  }
  for (const s of byRank) {
    let n = taken.get(s);
    if (!n) continue;
    while (n < s.lines.length) {
      const cost = tokensOf(`${s.lines[n]}\n`);
      if (cost > left) break;
      left -= cost;
      n++;
    }
    taken.set(s, n);
  }
  return open
    .filter((s) => taken.has(s))
    .map((s) => {
      const n = taken.get(s)!;
      const more = s.lines.length - n;
      return [`## ${s.title}`, ...s.lines.slice(0, n), ...(more ? [`… ${more} more`] : [])].join('\n');
    })
    .join('\n');
}

// ---------- actions ----------

export const MEAL_IDS = ['breakfast', 'pre', 'lunch', 'snacks', 'post', 'dinner'] as const;

/** Things the AI may name by a short ref ("t3") instead of a database id: a ref that isn't in the list was made up. */
export type Refs = {
  tasks: Record<string, number>;
  foods: Record<string, number>;
  routines: Record<string, number>;
  events: Record<string, string>; // calendar events and gym slots that may be moved
  exams: Record<string, string>; // "date|subject"
  free: Record<string, { date: string; from: string; to: string }>; // time the planner keeps free
  meals: readonly string[]; // today's planned meals with food, by meal id
};
export const NO_REFS: Refs = { tasks: {}, foods: {}, routines: {}, events: {}, exams: {}, free: {}, meals: [] };

/** What the planner (src/scheduler.ts) can be told; carried out in src/assistant/plan-tools.ts. Times are HH:MM, `to` can be 24:00. */
export type PlanAction =
  | { tool: 'replan'; date: string; days: number; from: string | null; to: string | null; all: boolean }
  | { tool: 'keep_free'; date: string; from: string; to: string }
  | { tool: 'use_again'; date: string; from: string; to: string }
  | { tool: 'gym_rules'; split: string[] | null; from: string | null; to: string | null; minutes: number | null }
  | { tool: 'day_hours'; days: 'school' | 'free' | null; from: string | null; to: string | null };
const PLAN_TOOLS = ['replan', 'keep_free', 'use_again', 'gym_rules', 'day_hours'] as const;
export const isPlanAction = (a: Action): a is PlanAction => (PLAN_TOOLS as readonly string[]).includes(a.tool);

export type Action =
  | PlanAction
  | { tool: 'edit_task'; id: number; minutes: number | null; priority: number | null }
  | { tool: 'study_sessions'; exam: string; sessions: number }
  | { tool: 'add_task'; title: string; due: string | null; time: string | null; minutes: number }
  | { tool: 'complete_task'; id: number }
  | { tool: 'move_task'; id: number; due: string; time: string | null }
  | { tool: 'delete_task'; id: number }
  | { tool: 'move_event'; eventId: string; date: string; time: string }
  | { tool: 'log_water'; ml: number }
  | { tool: 'log_food'; foodId: number; grams: number; meal: string }
  | { tool: 'quick_food'; name: string; kcal: number; protein: number; carbs: number; fat: number; meal: string }
  | { tool: 'confirm_meal'; meal: string }
  | { tool: 'log_weight'; kg: number }
  | { tool: 'plan_workout'; routineId: number; date: string | null; time: string | null }
  | { tool: 'start_workout'; routineId: number | null };
export type ToolName = Action['tool'];

/** What the AI is told about each tool. Arguments are flat, because one schema covers them all. */
export const TOOL_GUIDE: Record<ToolName, string> = {
  add_task: 'title; optional date, time, minutes',
  complete_task: 'ref (task)',
  move_task: 'ref (task), date; optional time (moves its block)',
  edit_task: 'ref (task); minutes (how long it takes) and/or priority (1 important, 2 normal, 3 can wait). The planner uses both',
  delete_task: 'ref (task)',
  move_event: 'ref (e = calendar event or gym slot), date, time (its new start; the length stays)',
  log_water: 'amount in ml (adds to today)',
  log_food: 'ref (food), amount in g, meal',
  quick_food: 'title, meal, kcal, protein, carbs, fat (for a food without a ref: estimate all four numbers yourself for the portion eaten, a usual one if none is named)',
  confirm_meal: 'meal (a planned meal eaten as planned)',
  log_weight: 'amount in kg',
  plan_workout: 'ref (r = routine); optional date, time. Puts a skipped workout back, or an extra one in. Without a date the app takes the first free day. The workouts after it move back by themselves, so never move those too; the screen shows their new days',
  start_workout: 'optional ref (routine)',
  replan: 'arranges the tasks, study sessions and gym of a day anew, around school and appointments ("I am running late", "replan my week"). date (default today), days (1 to 7, default 1), time (nothing before it on the first day, such as when they get home), end (nothing after it), all (true only if tasks placed by hand may move too)',
  keep_free: 'date, time, end: the planner leaves this time empty and moves what is there (no time and end = the whole day)',
  use_again: 'ref (k = time kept free): the planner may use it again',
  gym_rules: 'the weekly gym plan; any of: time and end (hours the gym may be in), minutes (length), title (the split in order, such as "Push, Pull, Legs", one workout a week each)',
  day_hours: 'hours the planner may use; end (latest), time (earliest, only for days without school), optional day_type "school" or "free"',
  study_sessions: 'ref (x = exam), amount (1 to 5 study sessions before it)',
};
export const TOOL_NAMES = Object.keys(TOOL_GUIDE) as ToolName[];

/** Actions that remove something: the confirmation says so and is never taken as given. */
export const isDestructive = (a: Action) => a.tool === 'delete_task';

/** The AI's raw action, before any check. */
export type RawAction = Partial<Record<'tool' | 'ref' | 'title' | 'date' | 'time' | 'end' | 'day_type' | 'all' | 'meal', unknown> & Record<'amount' | 'days' | 'priority' | 'minutes' | 'kcal' | 'protein' | 'carbs' | 'fat', unknown>>;
export type Checked = { ok: true; action: Action } | { ok: false; error: string };

const isYmd = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const x = new Date(y, m - 1, d);
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; // 2026-02-30 isn't a day
};
const isHm = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const absent = (v: unknown) => v == null || v === '';

const PLAN_DAYS = 7; // as far as the scheduler plans
const dayMs = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const plusYear = (ymd: string) => `${Number(ymd.slice(0, 4)) + 1}${ymd.slice(4)}`;

/** The AI sometimes sends a number as text ("300", "5 g"). */
const NUMBERS = ['amount', 'days', 'priority', 'minutes', 'kcal', 'protein', 'carbs', 'fat'] as const;
function withNumbers(raw: RawAction): RawAction {
  const out = { ...raw };
  for (const k of NUMBERS) {
    const m = typeof out[k] === 'string' ? (out[k] as string).trim().match(/^(\d+(?:[.,]\d+)?) ?(?:g|kg|ml|kcal|min|minutes)?$/i) : null;
    if (m) out[k] = num(m[1]);
  }
  return out;
}

/** The four numbers of an estimated food. One that is missing follows from the others (4 kcal per g protein and carbs, 9 per g fat); null when more are. */
function estimate({ kcal, protein, carbs, fat }: RawAction) {
  const missing = [kcal, protein, carbs, fat].filter(absent).length;
  if (missing > 1) return null;
  const [k, p, c, f] = [kcal, protein, carbs, fat].map(Number);
  const rest = (n: number) => Math.max(0, Math.round(n));
  return {
    kcal: absent(kcal) ? rest(4 * p + 4 * c + 9 * f) : kcal,
    protein: absent(protein) ? rest((k - 4 * c - 9 * f) / 4) : protein,
    carbs: absent(carbs) ? rest((k - 4 * p - 9 * f) / 4) : carbs,
    fat: absent(fat) ? rest((k - 4 * p - 4 * c) / 9) : fat,
  };
}

/** Checks one action from the AI. Every value is checked here, whatever the schema promised; `today` is YYYY-MM-DD. */
export function checkAction(given: RawAction, refs: Refs, today: string): Checked {
  const raw = withNumbers(given);
  const no = (error: string): Checked => ({ ok: false, error });
  const yes = (action: Action): Checked => ({ ok: true, action });
  const pick = <T,>(from: Record<string, T>): T | null => (typeof raw.ref === 'string' && Object.hasOwn(from, raw.ref) ? from[raw.ref] : null);
  const dayOk = (v: unknown): v is string => isYmd(v) && v >= today && v <= plusYear(today);
  const mealOk = (MEAL_IDS as readonly unknown[]).includes(raw.meal);
  const meal = raw.meal as string;
  const hm = (v: unknown) => (absent(v) ? null : (v as string));
  // a time of day and a later end, each optional
  const hoursOk = (absent(raw.time) || isHm(raw.time)) && (absent(raw.end) || raw.end === '24:00' || isHm(raw.end)) && (absent(raw.time) || absent(raw.end) || (raw.time as string) < (raw.end as string));

  switch (raw.tool) {
    case 'add_task': {
      const title = text(raw.title, 120);
      if (!title) return no('The task has no name.');
      if (!absent(raw.date) && !dayOk(raw.date)) return no('That date doesn’t work for a task.');
      if (!absent(raw.time) && !isHm(raw.time)) return no('That time doesn’t work for a task.');
      if (!absent(raw.minutes) && !inRange(raw.minutes, 5, 600)) return no('A task lasts from 5 minutes to 10 hours.');
      const time = absent(raw.time) ? null : (raw.time as string);
      const due = absent(raw.date) ? (time ? today : null) : (raw.date as string); // a time without a day means today
      return yes({ tool: 'add_task', title, due, time, minutes: absent(raw.minutes) ? 30 : Math.round(raw.minutes as number) });
    }
    case 'complete_task':
    case 'delete_task': {
      const id = pick(refs.tasks);
      return id == null ? no('I couldn’t find that task.') : yes({ tool: raw.tool, id });
    }
    case 'move_task': {
      const id = pick(refs.tasks);
      if (id == null) return no('I couldn’t find that task.');
      if (!dayOk(raw.date)) return no('That date doesn’t work for a task.');
      if (!absent(raw.time) && !isHm(raw.time)) return no('That time doesn’t work for a task.');
      return yes({ tool: 'move_task', id, due: raw.date, time: absent(raw.time) ? null : (raw.time as string) });
    }
    case 'move_event': {
      const eventId = pick(refs.events);
      if (eventId == null) return no('I can’t move that one. Repeating events and other people’s calendars stay as they are.');
      return dayOk(raw.date) && isHm(raw.time) ? yes({ tool: 'move_event', eventId, date: raw.date, time: raw.time }) : no('I need a day and a time to move it to.');
    }
    case 'edit_task': {
      const id = pick(refs.tasks);
      if (id == null) return no('I couldn’t find that task.');
      if (absent(raw.minutes) && absent(raw.priority)) return no('What should I change about the task?');
      if (!absent(raw.minutes) && !inRange(raw.minutes, 5, 600)) return no('A task lasts from 5 minutes to 10 hours.');
      if (!absent(raw.priority) && ![1, 2, 3].includes(raw.priority as number)) return no('A task is important, normal or can wait.');
      return yes({ tool: 'edit_task', id, minutes: absent(raw.minutes) ? null : Math.round(raw.minutes as number), priority: absent(raw.priority) ? null : (raw.priority as number) });
    }
    case 'study_sessions': {
      const exam = pick(refs.exams);
      if (exam == null) return no('I couldn’t find that exam.');
      return inRange(raw.amount, 1, 5) ? yes({ tool: 'study_sessions', exam, sessions: Math.round(raw.amount) }) : no('I plan one to five study sessions for an exam.');
    }
    case 'replan': {
      const date = absent(raw.date) ? today : raw.date;
      const days = absent(raw.days) ? 1 : raw.days;
      const ahead = dayOk(date) ? Math.round((dayMs(date) - dayMs(today)) / 86400000) : -1;
      if (ahead < 0 || ahead >= PLAN_DAYS || !inRange(days, 1, 31)) return no('I plan today and the next six days.');
      if (!hoursOk) return no('Those times don’t work.');
      return yes({ tool: 'replan', date: date as string, days: Math.min(Math.round(days), PLAN_DAYS - ahead), from: hm(raw.time), to: hm(raw.end), all: raw.all === true });
    }
    case 'keep_free':
      if (!dayOk(raw.date)) return no('Which day should I keep free?');
      return hoursOk ? yes({ tool: 'keep_free', date: raw.date, from: hm(raw.time) ?? '00:00', to: hm(raw.end) ?? '24:00' }) : no('Those times don’t work.');
    case 'use_again': {
      const kept = pick(refs.free);
      return kept ? yes({ tool: 'use_again', ...kept }) : no('I couldn’t find that time.');
    }
    case 'gym_rules': {
      const split = absent(raw.title) ? null : text(raw.title, 200).split(',').map((p) => p.trim()).filter(Boolean);
      if (split && (!split.length || split.length > 7 || new Set(split.map((p) => p.toLowerCase())).size < split.length)) return no('A gym split has one to seven different workouts.');
      if (!hoursOk || raw.end === '24:00') return no('Those times don’t work.');
      if (!absent(raw.minutes) && !inRange(raw.minutes, 15, 240)) return no('A workout lasts from 15 minutes to 4 hours.');
      if (!split && absent(raw.time) && absent(raw.end) && absent(raw.minutes)) return no('What should I change about the gym plan?');
      return yes({ tool: 'gym_rules', split, from: hm(raw.time), to: hm(raw.end), minutes: absent(raw.minutes) ? null : Math.round(raw.minutes as number) });
    }
    case 'day_hours': {
      const days = raw.day_type === 'school' || raw.day_type === 'free' ? raw.day_type : null;
      if (!hoursOk || raw.end === '24:00') return no('Those times don’t work.');
      if (days === 'school' && !absent(raw.time)) return no('On school days I plan from the last lesson on. I can change when the day ends.');
      if (absent(raw.time) && absent(raw.end)) return no('Which hours should I use?');
      return yes({ tool: 'day_hours', days, from: hm(raw.time), to: hm(raw.end) });
    }
    case 'log_water':
      return inRange(raw.amount, 10, 3000) ? yes({ tool: 'log_water', ml: Math.round(raw.amount) }) : no('Water goes from 10 ml to 3 litres at a time.');
    case 'log_food': {
      const foodId = pick(refs.foods);
      if (foodId == null) return no('I couldn’t find that food.');
      if (!mealOk) return no('Which meal was it?');
      return inRange(raw.amount, 1, 3000) ? yes({ tool: 'log_food', foodId, grams: Math.round(raw.amount), meal }) : no('That portion doesn’t look right.');
    }
    case 'quick_food': {
      const name = text(raw.title, 80);
      if (!name) return no('The food has no name.');
      if (!mealOk) return no('Which meal was it?');
      const n = estimate(raw);
      if (!n) return no(`I still need the ${(['kcal', 'protein', 'carbs', 'fat'] as const).filter((k) => absent(raw[k])).join(', ')} for ${name}.`);
      const { kcal, protein, carbs, fat } = n;
      if (!inRange(kcal, 0, 5000)) return no('The calories have to be between 0 and 5000.');
      if (!inRange(protein, 0, 400) || !inRange(carbs, 0, 800) || !inRange(fat, 0, 400)) return no('The protein, carbs or fat are too high for one meal.');
      return yes({ tool: 'quick_food', name, kcal, protein, carbs, fat, meal });
    }
    case 'confirm_meal':
      return mealOk && refs.meals.includes(meal) ? yes({ tool: 'confirm_meal', meal }) : no('There’s no planned food for that meal today.');
    case 'log_weight':
      return inRange(raw.amount, 30, 300) ? yes({ tool: 'log_weight', kg: Math.round(raw.amount * 10) / 10 }) : no('That body weight doesn’t look right.');
    case 'plan_workout': {
      const routineId = pick(refs.routines);
      if (routineId == null) return no('I couldn’t find that routine.');
      if (!absent(raw.date) && !dayOk(raw.date)) return no('That day doesn’t work for a workout.');
      if (!absent(raw.time) && !isHm(raw.time)) return no('That time doesn’t work for a workout.');
      return yes({ tool: 'plan_workout', routineId, date: absent(raw.date) ? null : (raw.date as string), time: absent(raw.time) ? null : (raw.time as string) });
    }
    case 'start_workout': {
      if (absent(raw.ref)) return yes({ tool: 'start_workout', routineId: null });
      const routineId = pick(refs.routines);
      return routineId == null ? no('I couldn’t find that routine.') : yes({ tool: 'start_workout', routineId });
    }
    default:
      return no('I can’t do that yet.');
  }
}

// ---------- the AI's answer ----------

export const MAX_ACTIONS = 5;
/** One more look at the phone's own data, for what the snapshot leaves out. */
export type Lookup = { kind: 'exercise'; name: string } | { kind: 'food_days' };
export type RawReply = { say?: unknown; actions?: unknown; lookup?: unknown; lookup_name?: unknown };

export const REPLY_SCHEMA = {
  type: 'object',
  required: ['say'],
  properties: {
    say: { type: 'string', description: 'What Jarvis says out loud' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['tool'],
        properties: {
          tool: { type: 'string', enum: TOOL_NAMES },
          ref: { type: 'string' },
          title: { type: 'string' },
          date: { type: 'string', description: 'YYYY-MM-DD' },
          time: { type: 'string', description: 'HH:MM, 24 h' },
          end: { type: 'string', description: 'HH:MM, 24 h' },
          days: { type: 'number' },
          day_type: { type: 'string', enum: ['school', 'free'] },
          all: { type: 'boolean' },
          priority: { type: 'number' },
          meal: { type: 'string', enum: [...MEAL_IDS] },
          amount: { type: 'number' },
          minutes: { type: 'number' },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          carbs: { type: 'number' },
          fat: { type: 'number' },
        },
      },
    },
    lookup: { type: 'string', enum: ['none', 'exercise', 'food_days'] },
    lookup_name: { type: 'string' },
  },
};

/** The AI's reply with every action checked. `problems` are said to the user; a bad action never hides behind a good one. */
export function readReply(raw: RawReply, refs: Refs, today: string) {
  const say = typeof raw.say === 'string' ? raw.say.trim() : '';
  const list = Array.isArray(raw.actions) ? raw.actions : [];
  const actions: Action[] = [];
  const problems: string[] = [];
  for (const a of list.slice(0, MAX_ACTIONS)) {
    const c = checkAction(a && typeof a === 'object' ? (a as RawAction) : {}, refs, today);
    if (c.ok) actions.push(c.action);
    else if (!problems.includes(c.error)) problems.push(c.error);
  }
  if (list.length > MAX_ACTIONS) problems.push(`I can do ${MAX_ACTIONS} things at a time.`);
  // a delete waits behind its own Undo, so it can't share a confirmation with other changes
  if (actions.length > 1 && actions.some(isDestructive)) {
    actions.splice(0);
    problems.push('I delete one task at a time, with nothing else alongside.');
  }
  // a new plan is worked out from how things stand now, so nothing else may change the plan in the same step
  const plans = (a: Action) => a.tool === 'plan_workout' || isPlanAction(a);
  const touches = (a: Action) => plans(a) || ['move_event', 'move_task', 'edit_task', 'study_sessions'].includes(a.tool);
  if (actions.some(plans) && actions.filter(touches).length > 1) {
    const first = actions.find(touches);
    actions.splice(0, actions.length, ...actions.filter((a) => a === first || !touches(a)));
    problems.push('I change the plan one step at a time, because the rest moves with it. Then the next.');
  }
  const name = text(raw.lookup_name, 60);
  const lookup: Lookup | null = raw.lookup === 'food_days' ? { kind: 'food_days' } : raw.lookup === 'exercise' && name ? { kind: 'exercise', name } : null;
  return { say, actions, problems, lookup };
}

// ---------- commands without the AI ----------

/** A command understood on the phone: works offline and costs no request. */
export type LocalIntent = { tool: 'log_water'; ml: number } | { tool: 'log_weight'; kg: number } | { tool: 'start_workout' } | { tool: 'add_task'; title: string } | { tool: 'mail' } | { tool: 'sent' };

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, half: 0.5,
  ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, halber: 0.5, halben: 0.5, halbe: 0.5, halbes: 0.5,
};
const num = (s: string | undefined) => (s == null ? null : (NUMBER_WORDS[s] ?? (/^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : null)));
const GLASS_ML = 250; // one glass in the Food tab
const N = String.raw`(\d+(?:[.,]\d+)?|[a-zäöü]+)`;

/** English and German. Only whole, plain commands match; anything more goes to the AI, so a question never logs something. */
export function parseLocal(input: string): LocalIntent | null {
  const spoken = input.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  const s = spoken.toLowerCase().replace(/^(?:hey |ok )?jarvis[, ]+/, '').replace(/^(?:please|bitte) /, '').replace(/ (?:please|bitte)$/, '');
  if (/^(?:what do you know about me|what did you (?:send|share)(?: to google)?|was weißt du über mich|was hast du (?:an google )?gesendet)\??$/.test(s)) return { tool: 'sent' };
  if (s.includes('?')) return null;

  let m = s.match(new RegExp(`^(?:log |add |drank |i drank |trage |ich habe )?${N}(?: an?)? ?(glass|glasses|glas|gläser|litres?|liters?|l|ml|millilitres?|milliliters?|milliliter)(?: of)? (?:water|wasser)(?: ein| getrunken| eintragen)?$`));
  if (m) {
    const n = num(m[1]);
    const ml = n == null ? 0 : Math.round(n * (m[2].startsWith('gl') ? GLASS_ML : m[2].startsWith('m') ? 1 : 1000));
    return ml >= 10 && ml <= 3000 ? { tool: 'log_water', ml } : null;
  }
  m = s.match(/^(?:log |set )?(?:my |mein )?(?:body ?weight|weight|gewicht|i weigh|ich wiege)(?: is| ist|:)? (\d{2,3}(?:[.,]\d)?)(?: ?(?:kg|kilos?|kilograms?|kilogramm))?$/);
  if (m) {
    const kg = num(m[1])!;
    return kg >= 30 && kg <= 300 ? { tool: 'log_weight', kg } : null;
  }
  if (/^(?:start|begin|starte|beginne) (?:my |a |the |mein |das |ein )?(?:workout|training|gym)$/.test(s)) return { tool: 'start_workout' };
  if (/^(?:any|do i have any|show me my|habe ich) (?:new |important |neue |wichtige )*(?:e-?mails?|mails?)$/.test(s)) return { tool: 'mail' };
  // the title keeps its own capitals, so it is cut from what was said
  m = spoken.match(/^(?:(?:hey |ok )?jarvis[, ]+)?(?:add (?:a )?task|new task|remind me to|neue aufgabe|aufgabe|erinnere mich an)[: ]+(.{2,120})$/i);
  if (m && !DATE_WORDS.test(m[1])) return { tool: 'add_task', title: m[1].trim() };
  return null;
}
/** A date in the sentence needs the AI: dropping it would file the task under the wrong day. */
const DATE_WORDS =
  /\b(today|tonight|tomorrow|next|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|tues|wednes|thurs|fri|satur|sun)day|at \d|\d{1,2}[:.]\d{2}|heute|morgen|übermorgen|nächste\w*|(?:mon|diens|donners|frei|sams|sonn)tag|mittwoch|um \d)\b/i;

/** A spoken or typed answer to "Shall I?". Only a plain yes or no counts; anything else is a new question. */
export function parseConfirm(input: string): 'yes' | 'no' | null {
  const s = input.trim().toLowerCase().replace(/[.!,]/g, '').replace(/\s+/g, ' ');
  if (/^(?:yes|yeah|yep|yes please|ok|okay|sure|do it|go ahead|confirm|ja|ja bitte|jo|klar|mach das|mach es|passt)$/.test(s)) return 'yes';
  if (/^(?:no|nope|no thanks|not now|cancel|don['’]t|stop|nein|nein danke|nicht jetzt|abbrechen|lass es)$/.test(s)) return 'no';
  return null;
}

const NAME = /(?<=^|[\s,.!?])(?:hey |hallo |ok(?:ay)? )?(?:d?jarvis|javis|jarwis|charvis|dscharvis)(?=$|[\s,.!?])[\s,.!?]*/gi;

/** The words after "Jarvis" ('' when only the name was said), or null when the name wasn't said. Spelled the ways dictation hears it. */
export function afterName(heard: string): string | null {
  const last = [...heard.matchAll(NAME)].at(-1);
  return last ? heard.slice(last.index + last[0].length).trim() : null;
}

const NOT_YES = /\?|\b(?:no|nope|not|don['’]?t|cancel|stop|wait|but|instead|change|nein|nicht|kein\w*|aber|warte|stopp|lieber|stattdessen|abbrechen)\b/i;
const STARTS_YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|go ahead|do it|do that|please do|sounds good|perfect|confirm|ja|jo|jawohl|klar|genau|gerne?|passt|mach|bitte)(?![a-zäöüß])/i;

/**
 * Whether what the user said agrees to the changes on the screen. In a conversation people say more than "yes" ("yeah, sounds good"),
 * but anything with a "but", a "not" or a question in it doesn't count, nor does a long sentence. The AI can't decide this.
 */
export function agrees(heard: string): boolean {
  const s = heard.trim().replace(/\s+/g, ' ').replace(/^(?:(?:hey |ok )?jarvis|um|uh|äh|hm)[, ]+/i, '');
  return parseConfirm(s) === 'yes' || (STARTS_YES.test(s) && !NOT_YES.test(s) && s.split(' ').length <= 8);
}

// ---------- voice ----------

export type Lang = 'en' | 'de';
export type VoiceInfo = { identifier: string; name: string; quality: string; language: string };

/** The voices for a language, the most natural first: Premium, then Enhanced, then the built-in ones; British/German ones lead. */
export function rankVoices(voices: VoiceInfo[], lang: Lang): VoiceInfo[] {
  const home = lang === 'en' ? 'en-GB' : 'de-DE';
  const score = (v: VoiceInfo) => (/premium/i.test(v.identifier) ? 4 : v.quality === 'Enhanced' ? 2 : 0) + (v.language === home ? 1 : 0);
  return voices
    .filter((v) => v.language.toLowerCase().startsWith(lang) && !/eloquence|speech\.synthesis\.voice\./i.test(v.identifier)) // the novelty and robot voices
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

// ---------- briefings ----------

export type BriefingKind = 'morning' | 'evening';
export type BriefingTimes = { morning: string; evening: string }; // HH:MM
export const BRIEFING_TIMES: BriefingTimes = { morning: '06:45', evening: '20:30' };
const MORNING_ENDS = 12 * 60; // a morning rundown at 3 pm is old news
const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** The briefing to show when the app opens, or null. `seen` holds the last date (YYYY-MM-DD) each kind was made. */
export function briefingDue(minutesNow: number, today: string, seen: Partial<Record<BriefingKind, string>>, times: BriefingTimes = BRIEFING_TIMES): BriefingKind | null {
  if (minutesNow >= minutesOf(times.evening)) return seen.evening === today ? null : 'evening';
  if (minutesNow >= minutesOf(times.morning) && minutesNow < MORNING_ENDS) return seen.morning === today ? null : 'morning';
  return null;
}
