import * as Calendar from 'expo-calendar';
import type { SQLiteDatabase } from 'expo-sqlite';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import { getSetting, setSetting } from '@/db';
import { createGymEvent, deleteGymEvent, getGymEvent, gymEventsBetween, isGymId, takeOverGymEvents, updateGymEvent, type GymEvent } from '@/gym-events';

const PLANNER_TITLE = 'Planner';
const HIDDEN_KEY = 'hidden_calendars';

/** An event of the iOS calendar, or a gym session, which only this app has. */
export type CalEvent = Calendar.ExpoCalendarEvent | GymEvent;
const isGym = (e: CalEvent): e is GymEvent => isGymId(e.id);

export async function requestCalendarAccess() {
  const { status } = await Calendar.requestCalendarPermissions();
  return status === 'granted';
}

// The app's own calendar; iOS syncs it like any other, so events added here show up everywhere. Gym sessions never go in (src/gym-events.ts).
export async function ensurePlannerCalendar() {
  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const existing = calendars.find((c) => c.title === PLANNER_TITLE && c.allowsModifications);
  if (existing) return existing;
  const source = Calendar.getDefaultCalendarSync().source;
  return Calendar.createCalendar({
    title: PLANNER_TITLE,
    color: '#4F7CFF',
    entityType: Calendar.EntityTypes.EVENT,
    sourceId: source.id,
    source,
    name: PLANNER_TITLE,
  });
}

export const getEventCalendars = () => Calendar.getCalendars(Calendar.EntityTypes.EVENT);
export const getHiddenCalendars = (db: SQLiteDatabase) => getSetting<string[]>(db, HIDDEN_KEY, []);
export const setHiddenCalendars = (db: SQLiteDatabase, ids: string[]) => setSetting(db, HIDDEN_KEY, ids);

/** Events from all visible calendars, with each calendar's color, and the gym sessions. Recurring events come back as single occurrences. */
export async function listVisibleEvents(db: SQLiteDatabase, start: Date, end: Date) {
  const [calendars, hidden, gym] = await Promise.all([getEventCalendars(), getHiddenCalendars(db), gymEventsBetween(db, start, end)]);
  const sessions = gym.map((event) => ({ event: event as CalEvent, color: '#4F7CFF', editable: true, own: true }));
  const visible = calendars.filter((c) => !hidden.includes(c.id));
  if (!visible.length) return sessions;
  const colorOf = new Map(visible.map((c) => [c.id, c.color ?? '#8E8E93']));
  const writable = new Set(visible.filter((c) => c.allowsModifications).map((c) => c.id));
  const own = new Set(visible.filter((c) => c.title === PLANNER_TITLE).map((c) => c.id));
  const events = await Calendar.listEvents(visible, start, end);
  const shown = events.map((event) => ({
    event: event as CalEvent,
    color: colorOf.get(event.calendarId) ?? '#8E8E93',
    editable: writable.has(event.calendarId),
    own: own.has(event.calendarId), // added in this app
  }));
  return [...shown, ...sessions];
}

/** iOS's own event screen: view, edit (repeat, alerts, calendar, location) or delete. A gym session opens in the app: a finished
 * workout its details, a planned one its day and time. */
export async function openEvent(db: SQLiteDatabase, event: CalEvent) {
  if (!isGym(event)) return void (await event.openInCalendar({ allowsEditing: true, instanceStartDate: event.startDate }));
  if (!event.notes.includes(WORKOUT_TAG)) return router.push({ pathname: '/gym-session', params: { id: event.id } });
  const w = await db.getFirstAsync<{ id: number }>('SELECT id FROM workouts WHERE calendar_event_id = ?', event.id);
  if (w) router.push({ pathname: '/history/[id]', params: { id: w.id } });
}

/** iOS's own new-event form, prefilled, in the Planner calendar. Default alert: 10 min before. */
export async function addEvent(start: Date, end: Date) {
  const planner = await ensurePlannerCalendar();
  return planner.addEventWithForm({ startDate: start, endDate: end });
}

/** A finished workout on Today and the timeline (a black key). Returns its id. */
export const addWorkoutEvent = (db: SQLiteDatabase, title: string, start: Date, end: Date, notes: string) => createGymEvent(db, title, start, end, `${notes}\n${WORKOUT_TAG}`);

export const ROUTINE_TAG = 'aio:routine:';
/** In the notes of a finished workout's event. */
export const WORKOUT_TAG = 'aio:workout';
/** In the notes of events the scheduler placed (gym slots); it may move those. */
export const AUTO_TAG = 'aio:auto';

export const routineIdOf = (notes: string | null | undefined) => {
  const m = notes?.match(/aio:routine:(\d+)/);
  return m ? Number(m[1]) : null;
};

/** A planned gym slot that is over with no workout logged that day. (A workout done at another time that day replaces the slot:
 * the scheduler deletes it.) `dayEvents` are that day's events, which include finished workouts' own events. */
export const isMissedWorkout = (ev: CalEvent, dayEvents: CalEvent[], now: Date) =>
  !!routineIdOf(ev.notes) &&
  !ev.notes?.includes(WORKOUT_TAG) &&
  new Date(ev.endDate) < now &&
  !dayEvents.some((o) => o.notes?.includes(WORKOUT_TAG) && new Date(o.startDate).toDateString() === new Date(ev.startDate).toDateString());

/** One event by its id, or null if it's gone. */
export const getEvent = (db: SQLiteDatabase, id: string): Promise<CalEvent | null> => isGymId(id) ? getGymEvent(db, id) : Calendar.ExpoCalendarEvent.get(id).catch(() => null);

/** Jarvis may move a single event of a writable calendar: one that repeats needs iOS's "this one or all" question. */
export const canMoveEvent = (e: CalEvent, editable: boolean) => editable && !e.allDay && !e.recurrenceRule && !e.notes?.includes(WORKOUT_TAG);

/** Puts an event back exactly: its times and its notes (moveEvent takes the scheduler's tag out of them). */
export const restoreEvent = (db: SQLiteDatabase, event: CalEvent, start: string, end: string, notes: string): Promise<unknown> =>
  isGym(event) ? updateGymEvent(db, event.id, new Date(start), new Date(end), notes) : event.update({ startDate: start, endDate: end, notes });

/** Deletes an event by id (e.g. a deleted workout's calendar entry). Missing events are ignored. */
export async function deleteEventById(db: SQLiteDatabase, id: string) {
  if (isGymId(id)) return void (await deleteGymEvent(db, id));
  try {
    const ev = await Calendar.ExpoCalendarEvent.get(id);
    await ev.delete();
  } catch {}
}

/** Deletes one event; for a repeating event only this occurrence (the whole series via the iOS event screen). */
export function deleteEvent(db: SQLiteDatabase, event: CalEvent): Promise<unknown> {
  if (isGym(event)) return deleteGymEvent(db, event.id);
  const target = event.recurrenceRule ? event.getOccurrenceSync({ instanceStartDate: event.startDate, futureEvents: false }) : event;
  return target.delete();
}

/** Drag/resize on the timeline. For a repeating event, asks whether to change only this occurrence. */
export function moveEvent(db: SQLiteDatabase, event: CalEvent, start: Date, end: Date): Promise<boolean> {
  // A slot the scheduler placed is pinned once you move it: the tag goes, so it is never moved for you again.
  const notes = event.notes?.replace(AUTO_TAG, '').trim() ?? '';
  if (isGym(event)) return updateGymEvent(db, event.id, start, end, notes).then(() => true);
  const apply = async (futureEvents: boolean) => {
    const target = event.recurrenceRule
      ? event.getOccurrenceSync({ instanceStartDate: event.startDate, futureEvents })
      : event;
    // ISO strings: events from Calendar.listEvents lack the JS wrapper that stringifies Dates, so Date objects fail natively.
    const pin = event.notes?.includes(AUTO_TAG) ? { notes } : {}; // a slot from before gym sessions left the calendar
    await target.update({ startDate: start.toISOString(), endDate: end.toISOString(), ...pin });
    return true;
  };
  if (!event.recurrenceRule) return apply(false);
  return new Promise((resolve, reject) =>
    Alert.alert('Repeating event', 'Change only this event, or this and all future ones?', [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'All future events', onPress: () => apply(true).then(resolve, reject) },
      { text: 'This event only', onPress: () => apply(false).then(resolve, reject) },
    ]),
  );
}

const TAKEN_KEY = 'gym_events_taken_over';

/** Moves the gym entries older versions wrote to the Planner calendar into the app, past and planned (Soroush's choice, 2026-12-25).
 * Runs once. Only entries this app tagged, in its own calendar; a repeating one stays, the app has no repeating sessions. */
export async function takeOverOldGymEvents(db: SQLiteDatabase) {
  if (await getSetting(db, TAKEN_KEY, false)) return 0;
  const planner = (await getEventCalendars()).filter((c) => c.title === PLANNER_TITLE && c.allowsModifications);
  const now = new Date();
  const year = 365 * 86400000; // iOS lists at most four years at once
  const events = planner.length ? await Calendar.listEvents(planner, new Date(now.getTime() - 2 * year), new Date(now.getTime() + year)) : [];
  const n = await takeOverGymEvents(db, events.filter((e) => !e.recurrenceRule && (routineIdOf(e.notes) || e.notes?.includes(WORKOUT_TAG))));
  await setSetting(db, TAKEN_KEY, true);
  return n;
}
