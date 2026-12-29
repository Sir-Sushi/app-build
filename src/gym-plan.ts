// Puts a skipped (or extra) workout into the plan: it gets its day, and the workouts after it move back to make room, in the same order.
// Everything it places is pinned, so the scheduler leaves it alone. The day arithmetic is `postpone` in src/lib/schedule.ts.
import type { SQLiteDatabase } from 'expo-sqlite';
import { AUTO_TAG, deleteEventById, getEvent, listVisibleEvents, restoreEvent, ROUTINE_TAG, routineIdOf, WORKOUT_TAG, type CalEvent } from '@/calendar';
import { getRoutine } from '@/gym';
import { createGymEvent } from '@/gym-events';
import { addDays, fromYmd, startOfDay, startOfWeek, ymd } from '@/lib/dates';
import { dayWindow, fits, freeSlots, insteadOf, insteadTag, postpone, type Span } from '@/lib/schedule';
import { planRules } from '@/scheduler';
import { openTasks } from '@/tasks';
import { lessonsBetween } from '@/webuntis';

const BACK_DAYS = 14; // how long ago a skipped workout can be
const AHEAD_DAYS = 28;
const STEP = 15 * 60000;

type Move = { event: CalEvent; start: Date; end: Date; notes: string };
/** `skipped` = it was planned and didn't happen. `moves` = the later workouts that change; `self` = its slot, if it already had a new one. */
export type Rebooking = { name: string; skipped: boolean; start: Date; end: Date; notes: string; self: CalEvent | null; moves: Move[] };

const clockOf = (d: Date) => d.toTimeString().slice(0, 5);
const at = (day: Date, hm: string) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hm.slice(0, 2)), Number(hm.slice(3, 5))).getTime();
const spanOf = (e: CalEvent): Span => ({ start: new Date(e.startDate).getTime(), end: new Date(e.endDate).getTime() });

/** Works out the new plan without changing anything. Without a day it takes the first one with room, without a time the usual one. */
export async function rebookWorkout(db: SQLiteDatabase, want: { routineId: number; date: string | null; time: string | null }): Promise<Rebooking> {
  const now = Date.now();
  const today = startOfDay(new Date());
  const routine = await getRoutine(db, want.routineId);
  if (!routine) throw new Error('That routine was deleted.');
  const name = routine.routine.name;
  const until = addDays(today, AHEAD_DAYS);
  const [events, lessons, tasks, { gym, hours, free: kept }, workouts] = await Promise.all([
    listVisibleEvents(db, addDays(today, -BACK_DAYS), until).catch(() => {
      throw new Error('I can’t see your calendar. Allow it in the iPhone’s Settings.');
    }),
    lessonsBetween(db, ymd(today), ymd(until)),
    openTasks(db),
    planRules(db),
    db.getAllAsync<{ start: string }>('SELECT start FROM workouts WHERE start >= ?', addDays(today, -BACK_DAYS).toISOString()),
  ]);
  const trained = new Set(workouts.map((w) => ymd(new Date(w.start))));
  const slots = events
    .filter(({ event: e, editable }) => editable && !e.allDay && !e.recurrenceRule && e.notes?.includes(ROUTINE_TAG) && !e.notes.includes(WORKOUT_TAG))
    .map((e) => e.event)
    .sort((a, b) => spanOf(a).start - spanOf(b).start);
  const upcoming = slots.filter((e) => spanOf(e).start > now);
  const same = (e: CalEvent) => routineIdOf(e.notes) === want.routineId;
  const skipped = slots.filter((e) => same(e) && spanOf(e).end < now && !trained.has(ymd(new Date(e.startDate)))).at(-1) ?? null;

  const busy: Span[] = [
    ...events.filter((e) => !e.event.allDay && !upcoming.includes(e.event)).map((e) => spanOf(e.event)),
    ...lessons.filter((l) => l.state !== 'cancelled').map((l) => ({ start: new Date(l.start).getTime(), end: new Date(l.end).getTime() })),
    ...tasks.filter((t) => t.start && t.auto !== 1).map((t) => ({ start: new Date(t.start!).getTime(), end: new Date(t.start!).getTime() + t.duration_min * 60000 })), // the scheduler moves its own
    ...kept.map((f) => ({ start: at(fromYmd(f.date), f.from), end: at(fromYmd(f.date), f.to) })),
  ];
  /** Its usual time that day, else the first free one in the gym hours, else any that day. */
  const place = (day: Date, hm: string, ms: number): number | null => {
    const usual = at(day, hm);
    if (usual > now && fits({ start: usual, end: usual + ms }, freeSlots([{ start: day.getTime(), end: addDays(day, 1).getTime() }], busy))) return usual;
    const soon = Math.ceil(now / STEP) * STEP;
    const school = lessons.filter((l) => l.start.slice(0, 10) === ymd(day) && l.state !== 'cancelled').map((l) => ({ start: new Date(l.start).getTime(), end: new Date(l.end).getTime() }));
    for (const w of [{ start: at(day, gym.from), end: at(day, gym.to) }, dayWindow(day, school, hours)]) {
      const free = freeSlots([{ start: Math.max(w.start, soon), end: w.end }], busy).find((s) => s.end - s.start >= ms);
      if (free) return free.start;
    }
    return null;
  };
  const sport = (day: Date) => lessons.some((l) => l.start.slice(0, 10) === ymd(day) && l.state !== 'cancelled' && /sport/i.test(l.subject));
  const restDay = (day: Date) => trained.has(ymd(day)) || sport(day);

  // the workout itself
  if (want.date && trained.has(want.date)) throw new Error('You already trained that day. Pick another one.');
  const days = want.date ? [fromYmd(want.date)] : Array.from({ length: 14 }, (_, i) => addDays(today, i)).filter((d) => !restDay(d));
  let found: { day: Date; start: number; ms: number; self: CalEvent | null } | null = null;
  for (const day of days) {
    // the scheduler may have planned it again already: then that slot moves, so the same workout isn't in one week twice
    const self = upcoming.find((e) => same(e) && spanOf(e).start < addDays(startOfWeek(day), 7).getTime()) ?? null;
    const like = self ?? skipped;
    const ms = like ? spanOf(like).end - spanOf(like).start : gym.minutes * 60000;
    const start = want.time ? at(day, want.time) : place(day, like ? clockOf(new Date(like.startDate)) : gym.from, ms);
    if (start == null || start <= now) continue;
    found = { day, start, ms, self };
    break;
  }
  if (!found) throw new Error(want.date && want.time ? 'That time is already over.' : want.date ? 'There’s no free time for it that day. Tell me a time, or another day.' : 'I found no free day for it in the next two weeks.');
  const { day, start, ms, self } = found;

  // the ones after it, no closer together than they were
  const later = upcoming.filter((e) => e !== self && spanOf(e).start >= day.getTime());
  const shifted = postpone(day, later.map((e) => spanOf(e).start), (i, d) => (restDay(d) ? null : place(d, clockOf(new Date(later[i].startDate)), spanOf(later[i]).end - spanOf(later[i]).start)));
  if (!shifted) throw new Error('I found no free days for the workouts after it.');

  /** Pinned (no AUTO_TAG). In another week than planned, it still counts for the old one, or the scheduler would plan it there again. */
  const notesFor = (notes: string, planned: Date, to: Date) => {
    const plain = notes.replace(AUTO_TAG, '').trim();
    const original = insteadOf(notes) ?? ymd(planned);
    const kept = plain.replace(/\n?aio:instead:\S+/, '').trim();
    return ymd(startOfWeek(fromYmd(original))) === ymd(startOfWeek(to)) ? kept : `${kept}\n${insteadTag(original)}`;
  };
  const first = new Date(start);
  const planned = self ? new Date(self.startDate) : skipped ? new Date(skipped.startDate) : first;
  const moves = later
    .map((event, i): Move => ({ event, start: new Date(shifted[i]), end: new Date(shifted[i] + spanOf(event).end - spanOf(event).start), notes: notesFor(event.notes ?? '', new Date(event.startDate), new Date(shifted[i])) }))
    // one that stays is only pinned, so the scheduler doesn't shuffle the plan that was just agreed on
    .filter((m) => m.start.getTime() !== spanOf(m.event).start || m.notes !== (m.event.notes ?? ''));
  // those before the new one stay too
  for (const e of upcoming) if (e !== self && !later.includes(e) && e.notes?.includes(AUTO_TAG)) moves.push({ event: e, start: new Date(e.startDate), end: new Date(e.endDate), notes: notesFor(e.notes, new Date(e.startDate), new Date(e.startDate)) });
  return { name, skipped: !!skipped, start: first, end: new Date(start + ms), notes: notesFor(self?.notes ?? `${ROUTINE_TAG}${want.routineId}`, planned, first), self, moves };
}

/** The workouts that get another time, in the order of the new plan. */
export const postponed = (r: Rebooking) => r.moves.filter((m) => m.start.getTime() !== spanOf(m.event).start);

/** Does it, all or nothing. Returns how to take it back. */
export async function applyRebooking(db: SQLiteDatabase, r: Rebooking): Promise<() => Promise<void>> {
  const back: (() => Promise<unknown>)[] = [];
  const undo = async () => {
    for (const b of [...back].reverse()) await b();
  };
  try {
    for (const m of [...r.moves, ...(r.self ? [{ event: r.self, start: r.start, end: r.end, notes: r.notes }] : [])]) {
      const e = await getEvent(db, m.event.id);
      if (!e || new Date(e.startDate).getTime() !== spanOf(m.event).start) throw new Error('Your workouts changed in the meantime. Ask me again.');
      const [start, end, notes] = [new Date(e.startDate).toISOString(), new Date(e.endDate).toISOString(), e.notes ?? ''];
      await restoreEvent(db, e, m.start.toISOString(), m.end.toISOString(), m.notes);
      back.push(() => restoreEvent(db, e, start, end, notes));
    }
    if (!r.self) {
      const id = await createGymEvent(db, r.name, r.start, r.end, r.notes);
      back.push(() => deleteEventById(db, id));
    }
  } catch (e) {
    await undo();
    throw e;
  }
  return undo;
}
