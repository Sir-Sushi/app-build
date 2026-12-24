import * as Calendar from 'expo-calendar';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert } from 'react-native';
import { getSetting, setSetting } from '@/db';

const PLANNER_TITLE = 'Planner';
const HIDDEN_KEY = 'hidden_calendars';

export type CalEvent = Calendar.ExpoCalendarEvent;

export async function requestCalendarAccess() {
  const { status } = await Calendar.requestCalendarPermissions();
  return status === 'granted';
}

// The app's own calendar; iOS syncs it like any other, so workouts/study blocks show up everywhere.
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

/** Events from all visible calendars, with each calendar's color. Recurring events come back as single occurrences. */
export async function listVisibleEvents(db: SQLiteDatabase, start: Date, end: Date) {
  const [calendars, hidden] = await Promise.all([getEventCalendars(), getHiddenCalendars(db)]);
  const visible = calendars.filter((c) => !hidden.includes(c.id));
  if (!visible.length) return [];
  const colorOf = new Map(visible.map((c) => [c.id, c.color ?? '#8E8E93']));
  const writable = new Set(visible.filter((c) => c.allowsModifications).map((c) => c.id));
  const own = new Set(visible.filter((c) => c.title === PLANNER_TITLE).map((c) => c.id));
  const events = await Calendar.listEvents(visible, start, end);
  return events.map((event) => ({
    event,
    color: colorOf.get(event.calendarId) ?? '#8E8E93',
    editable: writable.has(event.calendarId),
    own: own.has(event.calendarId), // written by this app (workouts, study blocks, ...)
  }));
}

/** iOS's own event screen: view, edit (repeat, alerts, calendar, location) or delete. */
export const openEvent = (event: CalEvent) =>
  event.openInCalendar({ allowsEditing: true, instanceStartDate: event.startDate });

/** iOS's own new-event form, prefilled, in the Planner calendar. Default alert: 10 min before. */
export async function addEvent(start: Date, end: Date) {
  const planner = await ensurePlannerCalendar();
  return planner.addEventWithForm({ startDate: start, endDate: end });
}

/** A finished workout as a Planner event (shows on Today and the timeline as a black key). Returns its id, or null without calendar access. */
export async function addWorkoutEvent(title: string, start: Date, end: Date, notes: string) {
  try {
    const planner = await ensurePlannerCalendar();
    // ISO strings: objects from getCalendars lack the JS wrapper that stringifies Dates
    const ev = await planner.createEvent({ title, startDate: start.toISOString(), endDate: end.toISOString(), notes: `${notes}
${WORKOUT_TAG}` });
    return ev.id;
  } catch {
    return null;
  }
}

/** Routine scheduled for a day: the iOS new-event form, prefilled; the note links it back to the routine. */
export async function scheduleRoutine(routineId: number, name: string, start: Date) {
  const planner = await ensurePlannerCalendar();
  return planner.addEventWithForm({ title: name, startDate: start.toISOString(), endDate: new Date(start.getTime() + 75 * 60000).toISOString(), notes: `${ROUTINE_TAG}${routineId}` });
}
export const ROUTINE_TAG = 'aio:routine:';
/** In the notes of a finished workout's event. */
export const WORKOUT_TAG = 'aio:workout';
/** In the notes of events the scheduler placed (gym slots); it may move those. */
export const AUTO_TAG = 'aio:auto';

/** A Planner event written without the iOS form (the scheduler's gym slots). Returns its id. */
export async function createPlannerEvent(title: string, start: Date, end: Date, notes: string) {
  const planner = await ensurePlannerCalendar();
  return (await planner.createEvent({ title, startDate: start.toISOString(), endDate: end.toISOString(), notes })).id;
}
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
export const getEvent = (id: string) => Calendar.ExpoCalendarEvent.get(id).catch(() => null);

/** Jarvis may move a single event of a writable calendar: one that repeats needs iOS's "this one or all" question. */
export const canMoveEvent = (e: CalEvent, editable: boolean) => editable && !e.allDay && !e.recurrenceRule && !e.notes?.includes(WORKOUT_TAG);

/** Puts an event back exactly: its times and its notes (moveEvent takes the scheduler's tag out of them). */
export const restoreEvent = (event: CalEvent, start: string, end: string, notes: string) => event.update({ startDate: start, endDate: end, notes });

/** Deletes an event by id (e.g. a deleted workout's calendar entry). Missing events are ignored. */
export async function deleteEventById(id: string) {
  try {
    const ev = await Calendar.ExpoCalendarEvent.get(id);
    await ev.delete();
  } catch {}
}

/** Deletes one event; for a repeating event only this occurrence (the whole series via the iOS event screen). */
export function deleteEvent(event: CalEvent) {
  const target = event.recurrenceRule ? event.getOccurrenceSync({ instanceStartDate: event.startDate, futureEvents: false }) : event;
  return target.delete();
}

/** Drag/resize on the timeline. For a repeating event, asks whether to change only this occurrence. */
export function moveEvent(event: CalEvent, start: Date, end: Date): Promise<boolean> {
  const apply = async (futureEvents: boolean) => {
    const target = event.recurrenceRule
      ? event.getOccurrenceSync({ instanceStartDate: event.startDate, futureEvents })
      : event;
    // ISO strings: events from Calendar.listEvents lack the JS wrapper that stringifies Dates, so Date objects fail natively.
    // A block the scheduler placed is pinned once you move it: the tag goes, so it is never moved for you again.
    const pin = event.notes?.includes(AUTO_TAG) ? { notes: event.notes.replace(AUTO_TAG, '').trim() } : {};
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
