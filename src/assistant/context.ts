// What Jarvis knows about a moment: today and tomorrow in a few hundred words, from the same functions the screens read. Only the kinds
// of data the user shares are even looked up. Tasks, foods and routines get short refs ("t3"); the AI never sees or names a database id.
import type { SQLiteDatabase } from 'expo-sqlite';
import { canMoveEvent, listVisibleEvents, ROUTINE_TAG, WORKOUT_TAG } from '@/calendar';
import { dayLogs, getTargets, getWaterGoal, mealTotals, plannedMeals, searchLocal, waterOn } from '@/food';
import { importantMail } from '@/gmail';
import { activeWorkout, bodyLogs, exerciseHistory, exerciseRecords, getExercise, getWorkout, listRoutines, recentWorkouts, searchExercises } from '@/gym';
import { fitContext, NO_REFS, type ContextSection, type Lookup, type Refs, type Share } from '@/lib/assistant';
import { addDays, fmtTime, fromYmd, startOfDay, ymd } from '@/lib/dates';
import { fmtKg, sessionSummary } from '@/lib/lifting';
import { mealLabel, sum } from '@/lib/nutrition';
import { supplementSub } from '@/lib/supplement-text';
import { gymWeek, planRules } from '@/scheduler';
import { dueOn } from '@/supplements';
import { openTasks } from '@/tasks';
import { lessonsBetween, type Lesson } from '@/webuntis';

/** Where the user is in the app, so "move this" and "what's on that day" mean something. */
export type Here = { screen: string; date?: string; taskId?: number; meal?: string; exerciseId?: string; workoutId?: number };
export type Snapshot = { text: string; refs: Refs };

const BUDGET = 2500; // tokens: about a hundredth of a free-tier minute, and quick to read for the model
const EXAMS_AHEAD = 21;

/** "Thu 2026-12-24": the weekday spares the model the arithmetic it gets wrong. */
const dayName = (d: string) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][fromYmd(d).getDay()]} ${d}`;
const hm = (iso: string) => fmtTime(new Date(iso));
const r = Math.round;

function lessonLine(l: Lesson) {
  const flags = [l.state === 'cancelled' ? 'CANCELLED' : l.state === 'changed' ? `changed${l.tag ? `: ${l.tag}` : ''}` : null, l.exam ? `EXAM: ${l.exam}` : null, l.homework.length ? `homework due: ${l.homework.join('; ')}` : null];
  return [`${dayName(l.start.slice(0, 10))} ${l.start.slice(11, 16)}-${l.end.slice(11, 16)} ${l.subject}`, l.room, ...flags].filter(Boolean).join(' | ');
}

export async function buildContext(db: SQLiteDatabase, now: Date, shares: readonly Share[], here: Here | null = null): Promise<Snapshot> {
  const has = (s: Share) => shares.includes(s);
  const today = ymd(now);
  const tomorrow = ymd(addDays(now, 1));
  const days = [...new Set([today, tomorrow, ...(here?.date ? [here.date] : [])])];
  const refs: Refs = { ...NO_REFS, tasks: {}, foods: {}, routines: {}, events: {}, exams: {}, free: {} };
  const sections: ContextSection[] = [];
  const add = (share: Share, title: string, rank: number, lines: string[]) => sections.push({ share, title, rank, lines });
  let taskHere = '';
  let gymHere: string | null = null;
  const eventRef = (id: string) => {
    const known = Object.keys(refs.events).find((k) => refs.events[k] === id);
    if (known) return known;
    const ref = `e${Object.keys(refs.events).length + 1}`;
    refs.events[ref] = id;
    return ref;
  };

  if (has('plan')) {
    const tasks = await openTasks(db);
    tasks.forEach((t, i) => (refs.tasks[`t${i + 1}`] = t.id));
    taskHere = Object.keys(refs.tasks).find((k) => refs.tasks[k] === here?.taskId) ?? '';
    const line = (t: (typeof tasks)[number], i: number) =>
      [`t${i + 1} ${t.title}`, t.due ? `due ${dayName(t.due)}${t.due < today ? ' OVERDUE' : ''}` : 'no date', t.start ? `planned ${dayName(ymd(new Date(t.start)))} ${hm(t.start)}, ${t.duration_min} min` : null, t.source === 'webuntis' ? 'homework' : t.source === 'study' ? 'study session' : null]
        .filter(Boolean)
        .join(' | ');
    add('plan', 'Open tasks', 1, tasks.map(line));

    const eventsOn = async (list: string[]) => (
      await Promise.all(
        list.map(async (d) => {
          const start = startOfDay(fromYmd(d));
          const found = await listVisibleEvents(db, start, addDays(start, 1)).catch(() => []);
          return found
            .filter((e) => has('gym') || !(e.event.notes?.includes(ROUTINE_TAG) || e.event.notes?.includes(WORKOUT_TAG))) // workouts are gym data
            .sort((a, b) => new Date(a.event.startDate).getTime() - new Date(b.event.startDate).getTime())
            .map(({ event: e, editable }) => `${canMoveEvent(e, editable) ? `${eventRef(e.id)} ` : ''}${dayName(d)} ${e.allDay ? 'all day' : `${fmtTime(new Date(e.startDate))}-${fmtTime(new Date(e.endDate))}`} ${e.title}`);
        }),
      )
    ).flat();
    add('plan', 'Calendar', 2, await eventsOn(days));
    add('plan', 'Calendar, rest of the week', 5, await eventsOn([2, 3, 4, 5, 6].map((n) => ymd(addDays(now, n))).filter((d) => !days.includes(d))));
    const rules = await planRules(db);
    rules.free.forEach((f, i) => (refs.free[`k${i + 1}`] = f));
    add('plan', 'Planner', 3, [
      `plans until ${rules.hours.schoolTo} on school days, ${rules.hours.freeFrom}-${rules.hours.freeTo} on others`,
      ...(has('gym') ? [`gym plan: ${rules.gym.split.join(', ')} | each once a week, ${rules.gym.from}-${rules.gym.to}, ${rules.gym.minutes} min`] : []),
      ...rules.free.map((f, i) => `k${i + 1} kept free: ${dayName(f.date)} ${f.from}-${f.to}`),
    ]);
  }

  if (has('school')) {
    const ahead = await lessonsBetween(db, today, ymd(addDays(now, EXAMS_AHEAD)));
    const other = here?.date && (here.date < today || here.date > ymd(addDays(now, EXAMS_AHEAD))) ? await lessonsBetween(db, here.date, here.date) : [];
    // on a Friday evening "school tomorrow" is Monday, so the next school day is always in
    const next = ahead.find((l) => l.state !== 'cancelled' && new Date(l.end) > now)?.start.slice(0, 10);
    const shown = new Set([...days, next]);
    add('school', 'Lessons', 3, [...ahead, ...other].filter((l) => shown.has(l.start.slice(0, 10))).map(lessonLine));
    const exams = [...new Map(ahead.filter((l) => l.exam && l.state !== 'cancelled').map((l) => [`${l.start.slice(0, 10)}|${l.subject}`, l])).entries()]; // the scheduler's own keys
    exams.forEach(([key], i) => (refs.exams[`x${i + 1}`] = key));
    add('school', 'Exams ahead', 1, exams.map(([, l], i) => `x${i + 1} ${dayName(l.start.slice(0, 10))} ${l.subject}: ${l.exam}`));
  }

  if (has('food')) {
    const [logs, goal, water, waterGoal, foods] = await Promise.all([dayLogs(db, today), getTargets(db), waterOn(db, today), getWaterGoal(db), searchLocal(db, '')]);
    const eaten = sum(logs.filter((l) => !l.planned));
    const m = (n: { kcal: number; protein: number; carbs: number; fat: number }) => `${r(n.kcal)} kcal, ${r(n.protein)} g protein, ${r(n.carbs)} g carbs, ${r(n.fat)} g fat`;
    add('food', 'Food today', 1, [
      `eaten: ${m(eaten)}`,
      ...(goal ? [`goal: ${m(goal)}`, `left: ${m({ kcal: goal.kcal - eaten.kcal, protein: goal.protein - eaten.protein, carbs: goal.carbs - eaten.carbs, fat: goal.fat - eaten.fat })}`] : ['no goal set']),
      `water: ${water} of ${waterGoal} ml`,
      ...logs.filter((l) => !l.planned).map((l) => `ate at ${mealLabel(l.meal)}: ${l.name}${l.grams ? `, ${r(l.grams)} g` : ''}`),
    ]);
    const meals = await Promise.all(days.map(async (d) => ({ d, list: await plannedMeals(db, d) })));
    refs.meals = meals[0].list.filter((x) => x.items.length).map((x) => x.meal); // days[0] is today
    add('food', 'Planned meals', 3, meals.flatMap(({ d, list }) => list.map((x) => `${dayName(d)} ${x.time} ${x.meal}: ${x.items.length ? x.items.map((i) => `${i.name}${i.grams ? ` ${r(i.grams)} g` : ''}`).join(', ') : 'no food chosen'} | ${r(x.kcal)} kcal`)));
    const due = await dueOn(db, today).catch(() => []);
    add('food', 'Supplements today', 5, due.map((s) => `${fmtTime(new Date(s.at))} ${s.name} | ${supplementSub(s)}`));
    const usual = foods.slice(0, 25);
    usual.forEach((f, i) => (refs.foods[`f${i + 1}`] = f.id));
    add('food', 'Foods the user logs (per 100 g)', 6, usual.map((f, i) => `f${i + 1} ${f.name}${f.brand ? ` (${f.brand})` : ''} | ${m(f)}${f.serving_g ? ` | serving ${f.serving_g} g` : ''}`));
  }

  if (has('gym')) {
    const [week, recent, routines] = await Promise.all([gymWeek(db, addDays(startOfDay(now), -7), 21), recentWorkouts(db, 6), listRoutines(db)]);
    add('gym', 'Gym: last 7 days and planned ahead', 2, week.map((s) => `${s.eventId && !s.done && s.start > now ? `${eventRef(s.eventId)} ` : ''}${dayName(ymd(s.start))} ${fmtTime(s.start)} ${s.title} | ${s.done ? 'done' : s.end && s.end < now ? 'skipped' : 'planned'}`));
    const running = await activeWorkout(db);
    const live = running && (await getWorkout(db, running.id));
    if (live) add('gym', 'Workout running now', 1, [`${running.name}, started ${hm(running.start)}`, ...live.exercises.map((x) => `${x.exercise.name}: ${x.sets.filter((s) => s.done).map((s) => `${s.weight != null ? `${fmtKg(s.weight)} kg x ` : ''}${s.reps ?? `${s.duration_sec ?? 0} s`}`).join(', ') || 'no set yet'} (${x.sets.filter((s) => s.done).length} of ${x.sets.length} sets)`)]);
    const seen = here?.workoutId ? await getWorkout(db, here.workoutId) : null;
    if (here?.exerciseId) gymHere = (await getExercise(db, here.exerciseId))?.name ?? null;
    else if (seen) gymHere = `${seen.workout.name} on ${dayName(ymd(new Date(seen.workout.start)))}`;
    add('gym', 'Last workouts', 4, recent.map((w) => `${dayName(ymd(new Date(w.start)))} ${w.name} | ${w.sets} sets, ${r(w.volume)} kg volume`));
    routines.forEach((x, i) => (refs.routines[`r${i + 1}`] = x.id));
    add('gym', 'Routines', 5, routines.map((x, i) => `r${i + 1} ${x.name}: ${x.exercises ?? 'empty'}`));
  }

  if (has('body')) add('body', 'Body weight, newest first', 4, (await bodyLogs(db, 'weight')).slice(0, 8).map((b) => `${dayName(b.date)} ${fmtKg(b.value)} kg`));

  if (has('mail')) add('mail', 'Important mail, last 7 days', 5, (await importantMail(db)).map((x) => `${dayName(ymd(new Date(x.received)))} from ${x.sender}: ${x.subject} | ${x.reason}`));

  const head = [
    `Now: ${dayName(today)} ${fmtTime(now)}. Tomorrow: ${dayName(tomorrow)}.`,
    here ? `The user is looking at: ${[here.screen, here.date ? dayName(here.date) : null, taskHere ? `task ${taskHere}` : null, here.meal ? mealLabel(here.meal) : null, gymHere].filter(Boolean).join(', ')}.` : null,
  ].filter(Boolean);
  return { text: `${head.join('\n')}\n${fitContext(sections, shares, BUDGET)}`, refs };
}

/** What the snapshot leaves out, fetched when the AI asks for it. Says so plainly when it isn't shared or isn't there. */
export async function runLookup(db: SQLiteDatabase, l: Lookup, now: Date, shares: readonly Share[]): Promise<string> {
  if (l.kind === 'food_days') {
    if (!shares.includes('food')) return 'The user does not share food data.';
    const rows = await mealTotals(db, ymd(addDays(now, -14)), ymd(addDays(now, -1)));
    const byDay = new Map<string, typeof rows>();
    for (const x of rows) byDay.set(x.date, [...(byDay.get(x.date) ?? []), x]);
    const total = (list: typeof rows, k: 'kcal' | 'protein' | 'carbs' | 'fat') => r(list.reduce((s, x) => s + x[k], 0));
    const lines = [...byDay].map(([d, list]) => `${dayName(d)}: ${total(list, 'kcal')} kcal, ${total(list, 'protein')} g protein, ${total(list, 'carbs')} g carbs, ${total(list, 'fat')} g fat`);
    return lines.length ? `Eaten on the last 14 days (days not listed have no log):\n${lines.join('\n')}` : 'Nothing logged in the last 14 days.';
  }
  if (!shares.includes('gym')) return 'The user does not share gym data.';
  const hits = await searchExercises(db, l.name, null);
  for (const e of hits) {
    const sessions = await exerciseHistory(db, e.id);
    if (!sessions.length) continue; // the library has 800+ exercises; the one they train is the one they mean
    const rec = await exerciseRecords(db, e.id);
    const lines = sessions.slice(0, 6).map((s) => {
      const sm = sessionSummary(s.sets);
      return `${dayName(ymd(new Date(s.start)))}: ${s.sets.filter((x) => x.type !== 'warmup').map((x) => `${x.weight != null ? `${fmtKg(x.weight)} kg x ` : ''}${x.reps ?? `${x.duration_sec ?? 0} s`}${x.rpe ? ` @${x.rpe}` : ''}`).join(', ')}${sm.e1rm ? ` | est. 1RM ${r(sm.e1rm)} kg` : ''}`;
    });
    return `${e.name}, newest first:\n${lines.join('\n')}\nRecords: heaviest ${fmtKg(rec.heaviest)} kg, best est. 1RM ${r(rec.best1rm)} kg, most reps ${rec.mostReps}`;
  }
  return `No logged sessions of "${l.name}".`;
}
