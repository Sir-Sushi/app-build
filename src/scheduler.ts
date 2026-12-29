// Smart scheduling (PLAN.md Step 6): fills free time with tasks, exam study sessions and gym slots, automatically on app open,
// after a sync and after a task is saved. Only moves what it placed itself (tasks.auto = 1, events tagged AUTO_TAG).
// Placement is plain arithmetic (src/lib/schedule.ts); Gemini only estimates durations, priorities and study sessions, once each.
import type { SQLiteDatabase } from 'expo-sqlite';
import { askGemini } from '@/ai';
import { AUTO_TAG, ROUTINE_TAG, WORKOUT_TAG, deleteEventById, getEvent, listVisibleEvents, restoreEvent, routineIdOf, takeOverOldGymEvents, type CalEvent } from '@/calendar';
import { createGymEvent } from '@/gym-events';
import { getSetting, setSetting } from '@/db';
import { getAiKey, plannedMeals } from '@/food';
import { addDays, addMinutes, fromYmd, startOfDay, startOfWeek, ymd } from '@/lib/dates';
import { DAY_HOURS, dayWindow, fits, freeSlots, insteadOf, partOf, plan, spreadDays, studyOffsets, type DayHours, type Job, type Span } from '@/lib/schedule';
import { changedWithUndo } from '@/lib/undo';
import { getTask, moveTask, openTasks, restoreTask, type Task } from '@/tasks';
import { lessonsBetween, type Lesson } from '@/webuntis';
import { planMeals } from '@/meal-plan';
import { syncSupplementReminders } from '@/supplements';

const HORIZON_DAYS = 7; // today + 6
const EXAM_AHEAD_DAYS = 21; // as far as WebUntis is synced
const DEFAULT_MIN = 30; // tasks.duration_min's default: a task still at 30 takes the AI's estimate
const STUDY_MIN = 45;
export const SESSIONS_KEY = 'exam_sessions'; // { "date|subject": n } from the AI, or from the user through Jarvis
/** One workout per part of the split each week, in this order; a part uses the routine whose name matches it. */
export type GymPlan = { split: string[]; from: string; to: string; minutes: number };
export const GYM_KEY = 'gym_plan';
export const GYM_DEFAULT: GymPlan = { split: ['Chest', 'Back', 'Legs', 'Arms & core'], from: '17:00', to: '20:00', minutes: 75 };
export const HOURS_KEY = 'plan_hours'; // DayHours
/** Time the planner leaves empty. Days that are over drop out. */
export type KeptFree = { date: string; from: string; to: string };
const FREE_KEY = 'kept_free';
// shortcut: no settings screen for these yet; Jarvis changes them (src/assistant/plan-tools.ts)

export type PlanRules = { gym: GymPlan; hours: DayHours; free: KeptFree[] };
export async function planRules(db: SQLiteDatabase): Promise<PlanRules> {
  const [gym, hours, free] = await Promise.all([getSetting<GymPlan>(db, GYM_KEY, GYM_DEFAULT), getSetting<DayHours>(db, HOURS_KEY, DAY_HOURS), getSetting<KeptFree[]>(db, FREE_KEY, [])]);
  const today = ymd(new Date());
  return { gym: gym.split?.length ? gym : { ...gym, split: GYM_DEFAULT.split }, hours, free: free.filter((f) => f.date >= today) }; // an older saved plan has no split
}
async function saveRules(db: SQLiteDatabase, r: PlanRules) {
  await setSetting(db, GYM_KEY, r.gym);
  await setSetting(db, HOURS_KEY, r.hours);
  await setSetting(db, FREE_KEY, r.free);
}

/** What the user asks the planner to do. `replan`: arrange these days anew, `all` = also what was placed by hand. `rules`: the rules from
 * now on. `fresh`: the time among `rules.free` that was just asked for, so what stands there makes way. */
export type PlanRequest = {
  replan?: { from: string; to: string; all: boolean };
  rules?: PlanRules;
  fresh?: KeptFree[];
};
/** One line of a plan: null `from` = it had no time, null `to` = it has none now. */
export type PlanChange = { title: string; from: Date | null; to: Date | null; gym?: boolean };

const listeners = new Set<() => void>();
/** Called after the scheduler changed something, so screens reload. Returns unsubscribe. */
export function onScheduled(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Tells the screens the plan changed. */
export const scheduleChanged = () => listeners.forEach((cb) => cb());

let running: Promise<void> | null = null;
/** Plans the next 7 days. Single-flight: a call while one runs joins it. Never throws (logs instead). */
export function runScheduler(db: SQLiteDatabase) {
  running ??= run(db)
    .catch((e) => console.log(`[scheduler] ${String(e)}`))
    .then(() => syncSupplementReminders(db)) // meals or the gym may have moved: supplement reminders follow
    .finally(() => {
      running = null;
    });
  return running;
}

type Exam = { key: string; date: string; subject: string; name: string };

/** Exams from tomorrow on (an exam today needs no more study), one per day and subject. */
async function examsAhead(db: SQLiteDatabase): Promise<Exam[]> {
  const from = addDays(startOfDay(new Date()), 1);
  const lessons = await lessonsBetween(db, ymd(from), ymd(addDays(from, EXAM_AHEAD_DAYS)));
  const out = new Map<string, Exam>();
  for (const l of lessons) {
    if (!l.exam || l.state === 'cancelled') continue;
    const date = l.start.slice(0, 10);
    const key = `${date}|${l.subject}`;
    if (!out.has(key)) out.set(key, { key, date, subject: l.subject, name: l.exam });
  }
  return [...out.values()];
}

const SCHEMA = {
  type: 'object',
  required: ['tasks', 'exams'],
  properties: {
    tasks: {
      type: 'array',
      items: { type: 'object', required: ['n', 'minutes', 'priority'], properties: { n: { type: 'integer' }, minutes: { type: 'integer' }, priority: { type: 'integer' } } },
    },
    exams: { type: 'array', items: { type: 'object', required: ['n', 'sessions'], properties: { n: { type: 'integer' }, sessions: { type: 'integer' } } } },
  },
};

const prompt = (today: string, tasks: string, exams: string) => `You help a high-school student plan their week. Today is ${today}.
For each numbered task estimate "minutes": realistic focused time to finish it (15 to 240, in steps of 15), and "priority": 1 = important or graded (homework, exam prep, deadlines, money, appointments), 2 = normal, 3 = nice to have.
For each numbered exam decide "sessions": how many 45-minute study sessions it needs (1 for a short quiz or vocabulary test, 3 for a normal test, 4 or 5 for a big exam or Klausur).
Return one result per task and per exam with its number.

Tasks:
${tasks || '(none)'}

Exams:
${exams || '(none)'}`;

/** One Gemini request for up to 20 tasks and the exams not judged yet. No key or offline: nothing happens (defaults apply). */
async function estimate(db: SQLiteDatabase, exams: Exam[]) {
  const key = await getAiKey(db);
  if (!key) return;
  const sessions = await getSetting<Record<string, number>>(db, SESSIONS_KEY, {});
  const newExams = exams.filter((e) => !(e.key in sessions));
  const tasks = await db.getAllAsync<{ id: number; title: string; notes: string | null; due: string | null }>(
    "SELECT id, title, notes, due FROM tasks WHERE done = 0 AND ai_at IS NULL AND source != 'study' ORDER BY id DESC LIMIT 20",
  );
  if (!tasks.length && !newExams.length) return;
  const tList = tasks.map((t, i) => `${i + 1}. ${t.title}${t.due ? ` | due ${t.due}` : ''}${t.notes ? ` | ${t.notes.slice(0, 300).replace(/\s+/g, ' ')}` : ''}`).join('\n');
  const eList = newExams.map((e, i) => `${i + 1}. ${e.subject}: ${e.name} on ${e.date}`).join('\n');
  const out = await askGemini<{ tasks: { n: number; minutes: number; priority: number }[]; exams: { n: number; sessions: number }[] }>(
    key,
    [{ type: 'text', text: prompt(ymd(new Date()), tList, eList) }],
    SCHEMA,
  );
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const r of out.tasks ?? []) {
      const t = tasks[r.n - 1];
      if (!t) continue;
      const min = Math.min(240, Math.max(15, Math.round((r.minutes || DEFAULT_MIN) / 15) * 15));
      await db.runAsync('UPDATE tasks SET ai_min = ?, priority = ?, ai_at = ? WHERE id = ?', min, Math.min(3, Math.max(1, r.priority || 2)), now, t.id);
    }
    // a task the AI skipped keeps the defaults and isn't asked again
    for (const t of tasks) await db.runAsync('UPDATE tasks SET ai_at = ? WHERE id = ? AND ai_at IS NULL', now, t.id);
  });
  for (const r of out.exams ?? []) if (newExams[r.n - 1]) sessions[newExams[r.n - 1].key] = r.sessions;
  for (const e of newExams) sessions[e.key] ??= 3;
  await setSetting(db, SESSIONS_KEY, sessions);
}

/** Study tasks for each exam ahead (due on the session's day); open ones of moved or past exams are removed. A missed session stays
 * (overdue), so it is planned again before the exam. */
async function syncStudy(db: SQLiteDatabase, exams: Exam[]) {
  const sessions = await getSetting<Record<string, number>>(db, SESSIONS_KEY, {});
  const today = ymd(new Date());
  const wanted = new Set<string>();
  for (const e of exams) {
    for (const off of studyOffsets(sessions[e.key] ?? 3)) {
      const day = ymd(addDays(fromYmd(e.date), -off));
      const id = `study:${e.key}:${off}`;
      wanted.add(id);
      if (day < today) continue; // a session that would already be past isn't created late
      const title = `Study ${e.subject}${e.name && e.name !== 'Exam' ? `: ${e.name}` : ''}`;
      const notes = `Exam ${fromYmd(e.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`;
      await db.runAsync(
        "INSERT OR IGNORE INTO tasks (title, notes, due, deadline, duration_min, source, external_id, priority, ai_at) VALUES (?,?,?,?,?,'study',?,1,?)",
        title,
        notes,
        day,
        fromYmd(e.date).toISOString(), // before the exam day
        STUDY_MIN,
        id,
        new Date().toISOString(),
      );
    }
  }
  const open = await db.getAllAsync<{ id: number; external_id: string }>("SELECT id, external_id FROM tasks WHERE source = 'study' AND done = 0");
  for (const t of open) if (!wanted.has(t.external_id)) await db.runAsync('DELETE FROM tasks WHERE id = ?', t.id);
}

const minutesOf = (t: Task) => (t.duration_min !== DEFAULT_MIN ? t.duration_min : (t.ai_min ?? DEFAULT_MIN)); // shortcut: a hand-set 30 min looks like the default
const at = (day: Date, hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
};
const endOfDay = (d: Date) => addDays(startOfDay(d), 1).getTime() - 1;
const span = (s: string | Date, minutes: number): Span => {
  const start = new Date(s).getTime();
  return { start, end: start + minutes * 60000 };
};

// dev only: what each run saw and did, in the Metro terminal
const fmt = (ms: number) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const log = (...a: unknown[]) => __DEV__ && console.log('[scheduler]', ...a);

type PlanEvent = Awaited<ReturnType<typeof listVisibleEvents>>[number];

/** The automatic run: gets what is new (exams, estimates), plans, and shows what it did with Undo. */
async function run(db: SQLiteDatabase) {
  log('run');
  const tookOver = await takeOverOldGymEvents(db).catch((e) => console.log(`[scheduler] old gym events: ${String(e)}`));
  if (tookOver) listeners.forEach((cb) => cb());
  const exams = await examsAhead(db);
  await estimate(db, exams).catch((e) => console.log(`[scheduler] AI estimate skipped: ${String(e)}`));
  await syncStudy(db, exams);
  const p = await makePlan(db);
  const { undo, changed } = await p.apply();
  if (p.quiet && !changed) listeners.forEach((cb) => cb()); // meals change quietly: no toast every time you eat off-plan
  if (changed) await changedWithUndo(`Planned ${changed} ${changed === 1 ? 'block' : 'blocks'}${p.unfit ? ` · ${p.unfit} didn’t fit` : ''}`, undo);
}

/** Works out what the user asked for, without changing anything. `apply` then makes exactly this plan and returns its undo. */
export async function previewPlan(db: SQLiteDatabase, ask: PlanRequest) {
  await running; // a run that is still going would change it underneath
  return makePlan(db, ask);
}

async function makePlan(db: SQLiteDatabase, ask?: PlanRequest) {
  const now = Date.now();
  const today = startOfDay(new Date());
  const end = addDays(today, HORIZON_DAYS);
  const weekStart = startOfWeek(today);
  const days = Array.from({ length: HORIZON_DAYS }, (_, i) => addDays(today, i));
  const [events, lessons, tasks, saved] = await Promise.all([
    listVisibleEvents(db, weekStart < today ? weekStart : today, addDays(startOfWeek(end), 7)), // throws without calendar access: then nothing is planned
    lessonsBetween(db, ymd(today), ymd(addDays(end, -1))),
    openTasks(db),
    planRules(db),
  ]);
  const rules = ask?.rules ?? saved;
  const { gym } = rules;

  // where blocks may go: each day's window, never in the past
  const soon = Math.ceil(now / 300000) * 300000; // next 5 minutes
  const school = (d: Date) => lessons.filter((l: Lesson) => l.start.slice(0, 10) === ymd(d) && l.state !== 'cancelled').map((l) => span(l.start, (new Date(l.end).getTime() - new Date(l.start).getTime()) / 60000));
   const freeSpan = (f: KeptFree): Span => ({ start: at(fromYmd(f.date), f.from), end: f.to === '24:00' ? endOfDay(fromYmd(f.date)) + 1 : at(fromYmd(f.date), f.to) });
  const { replan: again } = ask ?? {};
  const inScope = (ms: number) => !!again && ymd(new Date(ms)) >= again.from && ymd(new Date(ms)) <= again.to;
  // asked for just now: what stands there makes way, also when it was placed by hand
  const cleared = (ask?.fresh ?? []).map(freeSpan);
  const inTheWay = (s: Span) => cleared.some((c) => s.start < c.end && s.end > c.start);
  const keptFree = rules.free.map(freeSpan);
  const dayHours = (d: Date) => freeSlots([dayWindow(d, school(d), rules.hours)].map((w) => ({ start: Math.max(w.start, soon), end: w.end })).filter((w) => w.start < w.end), keptFree, 0);
  const windows = days.flatMap(dayHours);
  const gymHours = (d: Date) => dayHours(d).map((w) => ({ start: Math.max(w.start, at(d, gym.from)), end: Math.min(w.end, at(d, gym.to)) })).filter((w) => w.start < w.end);

  const timed = events.filter((e) => !e.event.allDay);

  // meals for today and tomorrow, around school and the gym (a finished workout, else a gym event that day)
  const lifted = await db.getAllAsync<{ start: string; end: string }>('SELECT start, end FROM workouts WHERE end IS NOT NULL AND start >= ?', today.toISOString());
  const gymOn = (d: Date): Span | null => {
    const w = lifted.find((x) => ymd(new Date(x.start)) === ymd(d));
    if (w) return { start: new Date(w.start).getTime(), end: new Date(w.end).getTime() };
    const e = timed.find((x) => x.event.notes?.includes(ROUTINE_TAG) && ymd(new Date(x.event.startDate)) === ymd(d));
    return e ? { start: new Date(e.event.startDate).getTime(), end: new Date(e.event.endDate).getTime() } : null;
  };
  // an answer to the user only reads the meals; the next run fits them to the new plan
  const mealsChanged = !ask && await planMeals(db, days.slice(0, 2), school, gymOn, now).catch((e) => {
    console.log(`[scheduler] meals skipped: ${String(e)}`);
    return false;
  });
  // pre- and post-workout meals sit next to the gym slot, so they don't push it away
  const meals = await Promise.all(days.map((d) => plannedMeals(db, ymd(d)).then((ms) => ms.filter((m) => m.meal !== 'pre' && m.meal !== 'post').map((m) => span(`${ymd(d)}T${m.time}`, 30)))));

  const spanOf = (e: PlanEvent): Span => ({ start: new Date(e.event.startDate).getTime(), end: new Date(e.event.endDate).getTime() });
  const done = await db.getAllAsync<{ start: string; end: string | null; name: string }>('SELECT start, end, name FROM workouts WHERE start >= ?', weekStart.toISOString());
  const liftedOn = (e: PlanEvent, finished: boolean) => done.some((w) => (!finished || w.end) && ymd(new Date(w.start)) === ymd(new Date(e.event.startDate)));
  const isAuto = (e: PlanEvent) => !!e.event.notes?.includes(AUTO_TAG);
  const lessonSpans = lessons.map((l) => span(l.start, (new Date(l.end).getTime() - new Date(l.start).getTime()) / 60000));

  // task blocks that make way: missed ones of the scheduler, and those the user wants arranged anew
  const makesWay = (t: Task) => {
    const s = span(t.start!, t.duration_min);
    return s.end <= now ? t.auto === 1 || inScope(s.start) : inTheWay(s) || (inScope(s.start) && (t.auto === 1 || again!.all));
  };
  const pinned = tasks.filter((t) => t.start && !makesWay(t) && (t.auto !== 1 || new Date(t.start).getTime() <= now)).map((t) => span(t.start!, t.duration_min)); // or running right now

  // gym slots the user's request touches: another time the same day where there is room (`shifts`), else they go and their part of the
  // split finds another day below (`displaced`)
  const shifts: { e: PlanEvent; job: Job }[] = [];
  const displaced: PlanEvent[] = [];
  for (const e of ask ? timed : []) {
    const s = spanOf(e);
    if (!e.editable || e.event.recurrenceRule || !e.event.notes?.includes(ROUTINE_TAG) || e.event.notes.includes(WORKOUT_TAG) || liftedOn(e, false)) continue;
    if (s.start < today.getTime() || s.start >= end.getTime()) continue;
    const newHours = !!ask?.rules && isAuto(e) && s.start > now && partOf(gym.split, e.event.title) >= 0 && (gym.minutes !== saved.gym.minutes || gym.from !== saved.gym.from || gym.to !== saved.gym.to);
    const mine = inScope(s.start) && (isAuto(e) || again!.all || s.end <= now);
    if (!newHours && !mine && !(s.end > now && inTheWay(s))) continue;
    const day = startOfDay(new Date(s.start));
    const minutes = isAuto(e) ? gym.minutes : (s.end - s.start) / 60000;
    const others = [...timed.filter((o) => o !== e && !(isAuto(o) && spanOf(o).start > now)).map(spanOf), ...lessonSpans, ...pinned];
    const len = minutes * 60000;
    // the time closest to the old one, in the gym hours if it can be
    const closest = (hours: Span[]) =>
      freeSlots(hours, others)
        .filter((x) => x.end - x.start >= len)
        .map((x) => Math.min(Math.max(s.start, x.start), x.end - len))
        .sort((a, b) => Math.abs(a - s.start) - Math.abs(b - s.start))[0];
    const to = closest(gymHours(day)) ?? (newHours ? undefined : closest(dayHours(day)));
    if (to != null) shifts.push({ e, job: { key: `s${e.event.id}`, minutes, earliest: to, deadline: to + len, rank: 0 } });
    else if (s.end > now) displaced.push(e); // one that is over stays as missed
  }
  // when one needs another day, the week is dealt out again in the order of the split, like in an automatic run; else that run would do it later
  if (displaced.length)
    for (const x of shifts.splice(0)) {
      const day = startOfDay(new Date(x.job.earliest));
      const stays = !isAuto(x.e) || !gymHours(day).some((w) => w.start <= x.job.earliest && x.job.deadline <= w.end);
      if (stays) shifts.push(x);
      else displaced.push(x.e);
    }
  const touched = new Set([...shifts.map((x) => x.e), ...displaced]);

  // fixed: events (except the scheduler's own future gym slots), lessons, meals, pinned or running task blocks
  const autoEvents = timed.filter((e) => !touched.has(e) && isAuto(e) && new Date(e.event.startDate).getTime() > now && new Date(e.event.startDate) < end); // later ones are left alone
  const busy: Span[] = [...timed.filter((e) => !autoEvents.includes(e) && !touched.has(e)).map(spanOf), ...lessonSpans, ...pinned, ...meals.flat()];
  const autoTasks: Task[] = [];
  const replan: Task[] = []; // the scheduler's blocks that were missed or now collide, and those the user wants arranged anew
  for (const t of tasks) {
    if (!t.start) continue;
    const s = span(t.start, t.duration_min);
    if (makesWay(t)) replan.push(t);
    else if (t.auto === 1 && s.start > now) autoTasks.push(t);
  }
  // the scheduler's future blocks stay where they are while they still fit (no reshuffling on every open)
  const keptEvents: typeof autoEvents = [];
  const kept: Span[] = [];
  const candidates = [
    ...autoTasks.map((t) => ({ s: span(t.start!, t.duration_min), t })),
    ...autoEvents.map((e) => ({ s: spanOf(e), e })),
  ].sort((a, b) => a.s.start - b.s.start);
  for (const c of candidates) {
    const tooLate = 't' in c && !!c.t?.deadline && c.s.end > new Date(c.t.deadline).getTime();
    if (!tooLate && fits(c.s, freeSlots(windows, [...busy, ...kept]))) {
      kept.push(c.s);
      if ('e' in c && c.e) keptEvents.push(c.e);
    } else if ('t' in c && c.t) replan.push(c.t);
  }
  let droppedEvents = [...displaced, ...autoEvents.filter((e) => !keptEvents.includes(e))];

  // jobs: untimed tasks due within the week (or no date), plus the replanned ones
  const lastDay = endOfDay(addDays(end, -1));
  const jobs: Job[] = shifts.map((x) => x.job);
  const byKey = new Map<string, Task>();
  for (const t of [...tasks.filter((t) => !t.start && t.auto !== 0), ...replan]) {
    if (t.due && t.due > ymd(addDays(end, -1))) continue; // later than the week: planned when it comes closer
    const hard = t.deadline ? new Date(t.deadline).getTime() : Infinity; // homework hand-in, exam day
    const dueDay = t.due ? fromYmd(t.due) : null;
    byKey.set(`t${t.id}`, t);
    jobs.push({
      key: `t${t.id}`,
      minutes: minutesOf(t),
      // study sessions keep their day (spacing); a day arranged anew doesn't spill into the days before it
      earliest: Math.max(now, t.source === 'study' && dueDay ? dueDay.getTime() : 0, again && t.start && inScope(new Date(t.start).getTime()) ? fromYmd(again.from).getTime() : 0),
      deadline: Math.min(dueDay ? Math.max(endOfDay(dueDay), endOfDay(today)) : lastDay, hard),
      rank: (t.priority ?? 2) + (t.due ? 0 : 3), // undated tasks after dated ones
      // overdue or due today with no time left today: your own tasks take the next free time; homework (handed in next day) and
      // study sessions (before the exam) don't
      late: ((!!t.due && t.due <= ymd(today)) || (!!ask && !!t.start)) && t.source !== 'webuntis' && t.source !== 'study',
    });
  }

  // gym: in each week (Mon–Sun) the 7 days touch, one workout per part of the split, on spread-out days. Workouts done and gym
  // events you placed count; the scheduler's own slots stay while they still match the plan, else they go.
  const gymJobs = new Map<string, { routineId: number | null; name: string }>();
  const split = gym.split;
  const routines: { id: number | null; name: string }[] = await db.getAllAsync<{ id: number; name: string }>('SELECT id, name FROM routines ORDER BY position, id');
  // a part with no routine yet gets an empty one with its name, to fill in later in Gym (made in `apply`)
  const newParts = split.filter((_, i) => !routines.some((r) => partOf(split, r.name) === i));
  routines.push(...newParts.map((name) => ({ id: null, name })));
  // planned gym slots (yours or the scheduler's) on a day you finished a workout at another time are replaced by it: they go.
  // One that is over with no workout that day was missed: it stays on the calendar, but its part is planned again this week.
  const slots = timed.filter((e) => e.event.notes?.includes(ROUTINE_TAG) && !e.event.notes.includes(WORKOUT_TAG) && !autoEvents.includes(e) && !touched.has(e));
  const replaced = slots.filter((e) => e.own && liftedOn(e, true));
  const missed = slots.filter((e) => new Date(e.event.endDate).getTime() < now && !liftedOn(e, false));
  if (replaced.length) log('replaced gym slots', replaced.map((e) => `${e.event.title} @ ${fmt(new Date(e.event.startDate).getTime())}`));
  const fixed = [
    ...done.map((w) => ({ day: ymd(new Date(w.start)), name: w.name })),
    ...slots.filter((e) => !replaced.includes(e) && !missed.includes(e)).map((e) => ({ day: ymd(new Date(e.event.startDate)), name: e.event.title })),
    ...shifts.map(({ e }) => ({ day: ymd(new Date(e.event.startDate)), name: e.event.title })),
    // put off into another week (src/gym-plan.ts): its old week doesn't get it a second time
    ...[...slots, ...shifts.map((x) => x.e)].flatMap((e) => (insteadOf(e.event.notes) ? [{ day: insteadOf(e.event.notes)!, name: e.event.title }] : [])),
  ];
  const wanted: { day: string; routineId: number | null; name: string }[] = [];
  // a day whose gym hours are kept free or taken gets no workout; another day does
  const taken = busy.slice(0, busy.length - meals.flat().length); // meals follow the gym
  const gymRoom = (d: Date) => freeSlots(gymHours(d), taken).some((s) => s.end - s.start >= gym.minutes * 60000);
  for (let ws = weekStart; ws < end; ws = addDays(ws, 7)) {
    const we = addDays(ws, 7);
    const inWeek = fixed.filter((f) => f.day >= ymd(ws) && f.day < ymd(we));
    const parts = split.filter((_, i) => !inWeek.some((f) => partOf(split, f.name) === i));
    // never on a day with school sport, unless that lesson is cancelled
    const sportDay = (d: Date) => lessons.some((l) => l.start.slice(0, 10) === ymd(d) && l.state !== 'cancelled' && /sport/i.test(l.subject));
    const open = days.filter((d) => d >= ws && d < we && !inWeek.some((f) => f.day === ymd(d)) && !sportDay(d) && gymRoom(d));
    spreadDays(open, Math.min(parts.length, split.length - new Set(inWeek.map((f) => f.day)).size)).forEach((d, i) => {
      const r = routines.find((x) => partOf([parts[i]], x.name) === 0)!;
      wanted.push({ day: ymd(d), routineId: r.id, name: r.name });
    });
  }
  const sameSlot = (e: (typeof autoEvents)[number], w: (typeof wanted)[number]) => ymd(new Date(e.event.startDate)) === w.day && e.event.title === w.name;
  for (const w of wanted) {
    if (keptEvents.some((e) => sameSlot(e, w))) continue; // already there
    gymJobs.set(`g${w.day}`, { routineId: w.routineId, name: w.name });
    jobs.push({ key: `g${w.day}`, minutes: gym.minutes, earliest: at(fromYmd(w.day), gym.from), deadline: at(fromYmd(w.day), gym.to), rank: 0 });
  }
  // the scheduler's slots that no longer match the plan go and free their time
  const stale = keptEvents.filter((e) => !wanted.some((w) => sameSlot(e, w)));
  for (const e of stale) {
    const i = kept.findIndex((k) => k.start === new Date(e.event.startDate).getTime());
    if (i >= 0) kept.splice(i, 1);
  }
  droppedEvents = [...droppedEvents, ...stale];

  const { placed, unplaced } = plan(jobs, freeSlots(windows, [...busy, ...kept]));
  // a gym slot that found no room after all can't stay in time that was just freed
  droppedEvents.push(...shifts.filter((x) => !placed.has(x.job.key) && spanOf(x.e).end > now && inTheWay(spanOf(x.e))).map((x) => x.e));
  if (__DEV__) {
    log('windows', windows.map((w) => `${fmt(w.start)}–${fmt(w.end).slice(-5)}`).join(', '));
    log('lessons', days.map((d) => `${ymd(d)}: ${school(d).map((l) => `${fmt(l.start).slice(-5)}–${fmt(l.end).slice(-5)}`).join(' ')}`).join(' | '));
    log('raw lessons', lessons.filter((l) => l.start.slice(0, 10) <= ymd(addDays(today, 2))).map((l) => `${l.start.slice(5)}–${l.end.slice(11)} ${l.subject} ${l.state ?? ''} also=${l.also.length}`));
    log('pinned/running tasks', tasks.filter((t) => t.start && !autoTasks.includes(t) && !replan.includes(t)).map((t) => `${t.title} @ ${fmt(new Date(t.start!).getTime())} (auto=${t.auto})`));
    log('kept', autoTasks.filter((t) => !replan.includes(t)).map((t) => `${t.title} @ ${fmt(new Date(t.start!).getTime())}`), keptEvents.length, 'gym events');
    log('gym', `split=${split.join(', ')} jobs=${gymJobs.size} dropped=${droppedEvents.length}`);
    log('placed', [...placed].map(([k, st]) => `${byKey.get(k)?.title ?? gymJobs.get(k)?.name ?? k} @ ${fmt(st)}`));
    log('unplaced', unplaced.map((k) => byKey.get(k)?.title ?? k));
  }

  // what changes, in the order of the new plan
  const moved = [...byKey].flatMap(([key, t]) => {
    const st = placed.get(key) ?? null;
    if (st == null ? !t.start : !!t.start && new Date(t.start).getTime() === st) return []; // stays an untimed to-do, or where it is
    return [{ t, st }];
  });
  const shifted = shifts.flatMap(({ e, job }) => {
    const st = placed.get(job.key);
    return st == null || (st === spanOf(e).start && spanOf(e).end - st === job.minutes * 60000) ? [] : [{ e, start: new Date(st), end: new Date(st + job.minutes * 60000) }];
  });
  const newSlots = [...gymJobs].flatMap(([key, g]) => (placed.has(key) ? [{ ...g, start: new Date(placed.get(key)!) }] : []));
  const gone = [...droppedEvents];
  const changes: PlanChange[] = [
    ...moved.map(({ t, st }) => ({ title: t.title, from: t.start ? new Date(t.start) : null, to: st == null ? null : new Date(st) })),
    ...shifted.map(({ e, start }) => ({ title: e.event.title, from: new Date(e.event.startDate), to: start })),
    ...newSlots.map((g) => {
      const i = gone.findIndex((e) => e.event.title === g.name); // the same workout, on another day
      const old = i < 0 ? null : gone.splice(i, 1)[0];
      return { title: g.name, from: old && new Date(old.event.startDate), to: g.start };
    }),
  ].filter((c) => c.from?.getTime() !== c.to?.getTime());
  changes.push(...gone.map((e) => ({ title: e.event.title, from: new Date(e.event.startDate), to: null, gym: true })));
  changes.sort((a, b) => (a.to?.getTime() ?? Infinity) - (b.to?.getTime() ?? Infinity));

  /** Makes this plan, all or nothing. What changed since it was worked out stays as it is. */
  const apply = async () => {
    const back: (() => Promise<unknown>)[] = [];
    const undo = async () => {
      for (const b of [...back].reverse()) await b();
      listeners.forEach((cb) => cb());
    };
    try {
      if (ask?.rules) {
        back.push(() => saveRules(db, saved));
        await saveRules(db, rules);
      }
      for (const name of newParts) {
        const { lastInsertRowId } = await db.runAsync('INSERT INTO routines (name, position) VALUES (?, (SELECT COALESCE(MAX(position), 0) + 1 FROM routines))', name);
        for (const g of newSlots) if (g.name === name && g.routineId == null) g.routineId = lastInsertRowId;
        if (ask) back.push(() => db.runAsync('DELETE FROM routines WHERE id = ?', lastInsertRowId));
      }
      for (const e of replaced) await deleteEventById(db, e.event.id);
      for (const { t, st } of moved) {
        const cur = await getTask(db, t.id);
        if (!cur || cur.done || cur.start !== t.start) continue;
        await moveTask(db, t.id, st != null ? new Date(st) : null, minutesOf(t), st != null ? 1 : null);
        // an automatic move that is undone is pinned, so it doesn't come right back
        back.push(() => (ask ? restoreTask(db, cur) : moveTask(db, t.id, t.start ? new Date(t.start) : null, t.duration_min, 0)));
      }
      for (const { e, start, end } of shifted) {
        const inHours = start.getTime() >= at(start, gym.from) && end.getTime() <= at(start, gym.to);
        const notes = inHours ? (e.event.notes ?? '') : (e.event.notes ?? '').replace(AUTO_TAG, '').trim(); // pinned, or the next run would bring it back into the gym hours
        const cur = await getEvent(db, e.event.id);
        if (!cur || new Date(cur.startDate).getTime() !== spanOf(e).start) continue;
        await restoreEvent(db, cur, start.toISOString(), end.toISOString(), notes);
        back.push(() => putBack(cur, e.event));
      }
      for (const e of droppedEvents) {
        const { title, startDate, endDate, notes } = e.event;
        await deleteEventById(db, e.event.id);
        back.push(() => createGymEvent(db, title, new Date(startDate), new Date(endDate), notes ?? ''));
      }
      for (const g of newSlots) {
        const id = await createGymEvent(db, g.name, g.start, addMinutes(g.start, gym.minutes), `${ROUTINE_TAG}${g.routineId}\n${AUTO_TAG}`);
        back.push(() => deleteEventById(db, id));
      }
    } catch (e) {
      await undo();
      throw e;
    }
    const changed = moved.length + shifted.length + Math.max(newSlots.length, droppedEvents.length);
    if (changed) listeners.forEach((cb) => cb());
    return { undo, changed };
  };
  const putBack = (cur: CalEvent, old: CalEvent) => restoreEvent(db, cur, new Date(old.startDate).toISOString(), new Date(old.endDate).toISOString(), old.notes ?? '');
  return { changes, newParts, apply, quiet: mealsChanged || replaced.length > 0, unfit: unplaced.filter((k) => byKey.has(k)).length };
}

export type GymSlot = { key: string; start: Date; end: Date | null; title: string; done: boolean; workoutId: number | null; routineId: number | null; eventId: string | null };

/** This week's gym (Mon–Sun) for the Gym tab, or `days` from `ws` on: finished workouts, and planned gym events on days without one, in time order. */
export async function gymWeek(db: SQLiteDatabase, ws = startOfWeek(new Date()), days = 7): Promise<GymSlot[]> {
  const we = addDays(ws, days);
  const [events, done] = await Promise.all([
    listVisibleEvents(db, ws, we).catch(() => []),
    db.getAllAsync<{ id: number; name: string; start: string; end: string; routine_id: number | null }>(
      'SELECT id, name, start, end, routine_id FROM workouts WHERE end IS NOT NULL AND start >= ? AND start < ?',
      ws.toISOString(),
      we.toISOString(),
    ),
  ]);
  const doneDays = new Set(done.map((w) => ymd(new Date(w.start))));
  return [
    ...done.map((w) => ({ key: `w${w.id}`, start: new Date(w.start), end: new Date(w.end), title: w.name, done: true, workoutId: w.id, routineId: w.routine_id, eventId: null })),
    ...events
      .filter((e) => e.event.notes?.includes(ROUTINE_TAG) && !doneDays.has(ymd(new Date(e.event.startDate))))
      .map((e) => ({
        key: `e${e.event.id}`,
        start: new Date(e.event.startDate),
        end: new Date(e.event.endDate),
        title: e.event.title,
        done: false,
        workoutId: null,
        routineId: routineIdOf(e.event.notes),
        eventId: e.event.id,
      })),
  ].sort((a, b) => a.start.getTime() - b.start.getTime());
}
