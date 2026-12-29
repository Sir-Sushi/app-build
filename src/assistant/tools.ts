// What Jarvis can change, only through the functions the screens use. `describe` writes the preview the user confirms; `runActions`
// does it and puts one Undo behind it. The arguments were checked in src/lib/assistant.ts; what may have changed since is checked again.
import type { SQLiteDatabase } from 'expo-sqlite';
import { getEvent, moveEvent, restoreEvent } from '@/calendar';
import { dayLogs, deleteLog, getFood, logFood, quickAdd, restorePlanned, setWater, updateLog, waterOn } from '@/food';
import { applyRebooking, postponed, rebookWorkout, type Rebooking } from '@/gym-plan';
import { activeWorkout, bodyLogs, deleteBodyLog, getRoutine, logBody } from '@/gym';
import { preparePlan } from '@/assistant/plan-tools';
import { getSetting, setSetting } from '@/db';
import { isPlanAction, type Action, type PlanAction } from '@/lib/assistant';
import { fmtShortDay, fmtTime, fromYmd, ymd } from '@/lib/dates';
import { fmtKg } from '@/lib/lifting';
import { mealLabel, scale } from '@/lib/nutrition';
import { beginWorkout } from '@/lib/start-workout';
import { changedWithUndo, deleteWithUndo } from '@/lib/undo';
import { taskKey } from '@/lib/use-day-data';
import { runScheduler, SESSIONS_KEY } from '@/scheduler';
import { deleteTask, getTask, moveTask, restoreTask, saveTask, setDone, type Task } from '@/tasks';

/** One line of the preview: what happens, and the detail that lets you catch a mistake. */
export type Preview = { title: string; detail: string };

const when = (due: string | null, time: string | null) => [due ? (due === ymd(new Date()) ? 'Today' : fmtShortDay(fromYmd(due))) : 'No date', time].filter(Boolean).join(' · ');
const at = (due: string, time: string) => {
  const d = fromYmd(due);
  d.setHours(Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  return d;
};

async function openTask(db: SQLiteDatabase, id: number): Promise<Task> {
  const t = await getTask(db, id);
  if (!t || t.done) throw new Error('That task is already done or deleted.');
  return t;
}

async function movableEvent(db: SQLiteDatabase, id: string) {
  const e = await getEvent(db, id);
  if (!e || e.recurrenceRule) throw new Error('That event is gone or repeats now. Move it in the Calendar.');
  return e;
}

/** The plan the user saw is the one that is made, even if a minute passed. */
const rebookings = new WeakMap<Action, Rebooking>();
const plans = new WeakMap<Action, Awaited<ReturnType<typeof preparePlan>>>();
async function planFor(db: SQLiteDatabase, a: PlanAction) {
  const plan = plans.get(a) ?? (await preparePlan(db, a));
  plans.set(a, plan);
  return plan;
}
const PRIORITY = ['', 'important', 'normal', 'can wait'];

export async function describe(db: SQLiteDatabase, a: Action): Promise<Preview> {
  if (isPlanAction(a)) {
    const { title, detail } = await planFor(db, a);
    return { title, detail };
  }
  switch (a.tool) {
    case 'add_task':
      return { title: `Add “${a.title}”`, detail: `${when(a.due, a.time)}${a.time ? ` · ${a.minutes} min` : ''}` };
    case 'complete_task':
      return { title: `Complete “${(await openTask(db, a.id)).title}”`, detail: 'Task' };
    case 'delete_task':
      return { title: `Delete “${(await openTask(db, a.id)).title}”`, detail: 'Removes the task' };
    case 'move_task': {
      const t = await openTask(db, a.id);
      const from = when(t.due, t.start ? new Date(t.start).toTimeString().slice(0, 5) : null);
      return { title: `Move “${t.title}”`, detail: `From ${from} to ${when(a.due, a.time)}` };
    }
    case 'move_event': {
      const e = await movableEvent(db, a.eventId);
      const from = new Date(e.startDate);
      return { title: `Move “${e.title}”`, detail: `From ${when(ymd(from), fmtTime(from))} to ${when(a.date, a.time)}` };
    }
    case 'edit_task': {
      const t = await openTask(db, a.id);
      return { title: `Change “${t.title}”`, detail: [a.minutes && `${t.duration_min} → ${a.minutes} min`, a.priority && PRIORITY[a.priority]].filter(Boolean).join(' · ') };
    }
    case 'study_sessions': {
      const [date, subject] = a.exam.split('|');
      return { title: `${a.sessions} study ${a.sessions === 1 ? 'session' : 'sessions'} for ${subject}`, detail: `Exam ${fmtShortDay(fromYmd(date))} · the planner places them` };
    }
    case 'log_water':
      return { title: `Log ${a.ml} ml of water`, detail: `${(await waterOn(db, ymd(new Date()))) + a.ml} ml today` };
    case 'log_food': {
      const f = await getFood(db, a.foodId);
      if (!f) throw new Error('That food was deleted.');
      const n = scale(f, a.grams);
      return { title: `Log ${a.grams} g ${f.name}`, detail: `${mealLabel(a.meal)} · ${Math.round(n.kcal)} kcal · ${Math.round(n.protein)} g protein` };
    }
    case 'quick_food':
      return { title: `Log ${a.name}`, detail: `${mealLabel(a.meal)} · about ${Math.round(a.kcal)} kcal · ${Math.round(a.protein)} g protein (estimate)` };
    case 'confirm_meal': {
      const items = await plannedItems(db, a.meal);
      return { title: `${mealLabel(a.meal)} eaten as planned`, detail: `${items.map((i) => i.name.split(' · ')[0]).join(', ')} · ${Math.round(items.reduce((s, i) => s + i.kcal, 0))} kcal` };
    }
    case 'log_weight':
      return { title: `Log ${fmtKg(a.kg)} kg`, detail: 'Body weight · Today' };
    case 'plan_workout': {
      const plan = rebookings.get(a) ?? (await rebookWorkout(db, a));
      rebookings.set(a, plan);
      const day = (d: Date) => when(ymd(d), fmtTime(d));
      return { title: plan.skipped ? `Put “${plan.name}” back` : `Plan “${plan.name}”`, detail: [day(plan.start), ...postponed(plan).map((m) => `${m.event.title} moves to ${day(m.start)}`)].join('\n') };
    }
    case 'start_workout': {
      const running = await activeWorkout(db);
      if (running) throw new Error(`“${running.name}” is still running. Finish it first.`);
      const routine = a.routineId ? await getRoutine(db, a.routineId) : null;
      return { title: `Start ${routine?.routine.name ?? 'an empty workout'}`, detail: routine ? `${routine.exercises.length} exercises` : 'Workout' };
    }
  }
}

async function plannedItems(db: SQLiteDatabase, meal: string) {
  const items = (await dayLogs(db, ymd(new Date()))).filter((l) => l.planned && l.meal === meal);
  if (!items.length) throw new Error('There’s no planned food for that meal any more.');
  return items;
}

type Undo = () => Promise<unknown>;

/** Does one action and returns how to take it back. */
async function apply(db: SQLiteDatabase, a: Exclude<Action, { tool: 'delete_task' | 'start_workout' }>): Promise<Undo> {
  const today = ymd(new Date());
  if (isPlanAction(a)) return (await planFor(db, a)).apply();
  switch (a.tool) {
    case 'edit_task': {
      const t = await openTask(db, a.id);
      const set = (min: number, ai: number | null, priority: number | null) => db.runAsync('UPDATE tasks SET duration_min = ?, ai_min = ?, priority = ?, ai_at = COALESCE(ai_at, ?) WHERE id = ?', min, ai, priority, new Date().toISOString(), t.id);
      await set(a.minutes ?? t.duration_min, a.minutes ?? t.ai_min, a.priority ?? t.priority); // ai_min too: at exactly 30 min the planner would take the AI's guess
      return () => set(t.duration_min, t.ai_min, t.priority);
    }
    case 'study_sessions': {
      const before = await getSetting<Record<string, number>>(db, SESSIONS_KEY, {});
      await setSetting(db, SESSIONS_KEY, { ...before, [a.exam]: a.sessions });
      return () => setSetting(db, SESSIONS_KEY, before);
    }
    case 'add_task': {
      const id = await saveTask(db, { title: a.title, notes: null, due: a.due, start: a.due && a.time ? at(a.due, a.time).toISOString() : null, duration_min: a.minutes, repeat: 'none', remind_min: null });
      return async () => {
        const t = await getTask(db, id);
        if (t) await deleteTask(db, t);
      };
    }
    case 'complete_task': {
      const t = await openTask(db, a.id);
      const next = await setDone(db, t, true);
      return async () => {
        const copy = next == null ? null : await getTask(db, next); // a repeating task made its next one
        if (copy) await deleteTask(db, copy);
        await restoreTask(db, t);
      };
    }
    case 'move_task': {
      const t = await openTask(db, a.id);
      if (a.time) await moveTask(db, t.id, at(a.due, a.time), t.duration_min);
      else await saveTask(db, { ...t, due: a.due, start: null }, t.id); // a day without a time: the scheduler may place it
      return () => restoreTask(db, t);
    }
    case 'move_event': {
      const e = await movableEvent(db, a.eventId);
      const [start, end] = [new Date(e.startDate), new Date(e.endDate)];
      const notes = e.notes ?? '';
      const to = at(a.date, a.time);
      await moveEvent(db, e, to, new Date(to.getTime() + end.getTime() - start.getTime())); // also pins a slot the scheduler placed
      return () => restoreEvent(db, e, start.toISOString(), end.toISOString(), notes);
    }
    case 'plan_workout':
      return applyRebooking(db, rebookings.get(a) ?? (await rebookWorkout(db, a)));
    case 'log_water': {
      await setWater(db, today, (await waterOn(db, today)) + a.ml);
      return async () => setWater(db, today, Math.max(0, (await waterOn(db, today)) - a.ml));
    }
    case 'log_food': {
      const f = await getFood(db, a.foodId);
      if (!f) throw new Error('That food was deleted.');
      const { lastInsertRowId } = await logFood(db, f, a.grams, today, a.meal);
      return () => deleteLog(db, lastInsertRowId);
    }
    case 'quick_food': {
      const { lastInsertRowId } = await quickAdd(db, today, a.meal, a.name, { kcal: a.kcal, protein: a.protein, carbs: a.carbs, fat: a.fat, fibre: null, sugar: null, salt: null });
      return () => deleteLog(db, lastInsertRowId);
    }
    case 'confirm_meal': {
      const items = await plannedItems(db, a.meal);
      for (const i of items) await updateLog(db, i, null, i.meal, true);
      return async () => {
        for (const i of items) await restorePlanned(db, i);
      };
    }
    case 'log_weight': {
      const before = (await bodyLogs(db, 'weight')).find((b) => b.date === today);
      await logBody(db, 'weight', today, a.kg);
      return async () => {
        if (before) return logBody(db, 'weight', today, before.value);
        const now = (await bodyLogs(db, 'weight')).find((b) => b.date === today);
        if (now) await deleteBodyLog(db, now.id);
      };
    }
  }
}

/**
 * Runs what the user confirmed. If one step fails, the ones before it are taken back, so a confirmation never ends half done.
 * The planner runs once the Undo time is over: its own "Planned 3 blocks" toast would replace this one.
 */
export async function runActions(db: SQLiteDatabase, actions: Action[]) {
  const del = actions.find((a) => a.tool === 'delete_task');
  if (del) {
    if (actions.length > 1) throw new Error('I delete one task at a time, with nothing else alongside.');
    const t = await openTask(db, del.id);
    return deleteWithUndo(taskKey(t), t.title, () => deleteTask(db, t));
  }
  const start = actions.find((a) => a.tool === 'start_workout');
  const undos: Undo[] = [];
  const undoAll = async () => {
    for (const u of [...undos].reverse()) await u();
  };
  let label = '';
  try {
    for (const a of actions) {
      if (a.tool === 'delete_task' || a.tool === 'start_workout') continue;
      label = (await describe(db, a)).title; // before the change: a completed task can't be described any more
      undos.push(await apply(db, a));
    }
  } catch (e) {
    await undoAll();
    throw e;
  }
  if (undos.length) await changedWithUndo(undos.length === 1 ? label : `${undos.length} changes made`, undoAll, () => void runScheduler(db));
  if (start) await beginWorkout(db, start.routineId ?? undefined); // last: it leaves the current screen
}
