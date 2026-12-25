// Gym sessions (planned slots and finished workouts) live in the app's own database, never in the iOS calendar. They have the shape of
// a calendar event, so the timeline, Today, the scheduler and the widgets treat them like one: see listVisibleEvents in calendar.ts.
import type { SQLiteDatabase } from 'expo-sqlite';

const PREFIX = 'gym:'; // tells their ids apart from iOS event ids

export type GymEvent = { id: string; title: string; startDate: string; endDate: string; notes: string; allDay: false; location: null; recurrenceRule: null };
type Row = { id: number; title: string; start: string; end: string; notes: string };

const toEvent = (r: Row): GymEvent => ({ id: `${PREFIX}${r.id}`, title: r.title, startDate: r.start, endDate: r.end, notes: r.notes, allDay: false, location: null, recurrenceRule: null });
const rowId = (id: string) => Number(id.slice(PREFIX.length));
export const isGymId = (id: string) => id.startsWith(PREFIX);

export async function gymEventsBetween(db: SQLiteDatabase, start: Date, end: Date) {
  const rows = await db.getAllAsync<Row>('SELECT * FROM gym_events WHERE start < ? AND end > ? ORDER BY start', end.toISOString(), start.toISOString());
  return rows.map(toEvent);
}

export async function getGymEvent(db: SQLiteDatabase, id: string) {
  const r = await db.getFirstAsync<Row>('SELECT * FROM gym_events WHERE id = ?', rowId(id));
  return r ? toEvent(r) : null;
}

/** Returns its id ("gym:12"). */
export async function createGymEvent(db: SQLiteDatabase, title: string, start: Date, end: Date, notes: string) {
  const { lastInsertRowId } = await db.runAsync('INSERT INTO gym_events (title, start, end, notes) VALUES (?,?,?,?)', title, start.toISOString(), end.toISOString(), notes);
  return `${PREFIX}${lastInsertRowId}`;
}

export const updateGymEvent = (db: SQLiteDatabase, id: string, start: Date, end: Date, notes: string) =>
  db.runAsync('UPDATE gym_events SET start = ?, end = ?, notes = ? WHERE id = ?', start.toISOString(), end.toISOString(), notes, rowId(id));

export const deleteGymEvent = (db: SQLiteDatabase, id: string) => db.runAsync('DELETE FROM gym_events WHERE id = ?', rowId(id));

type PhoneEvent = { id: string; title: string; startDate: string | Date; endDate: string | Date; notes: string | null; delete: () => Promise<unknown> };

/** Takes over gym entries older versions wrote to the iOS calendar: each is copied here first, then deleted there. Safe to run again
 * after a crash in between (ical_id is unique, so nothing is copied twice). Returns how many. */
export async function takeOverGymEvents(db: SQLiteDatabase, events: PhoneEvent[]) {
  for (const e of events) {
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'INSERT OR IGNORE INTO gym_events (title, start, end, notes, ical_id) VALUES (?,?,?,?,?)',
        e.title,
        new Date(e.startDate).toISOString(),
        new Date(e.endDate).toISOString(),
        e.notes ?? '',
        e.id,
      );
      // a finished workout points at its entry, so deleting the workout still removes it
      await db.runAsync(`UPDATE workouts SET calendar_event_id = (SELECT '${PREFIX}' || id FROM gym_events WHERE ical_id = ?) WHERE calendar_event_id = ?`, e.id, e.id);
    });
    await e.delete();
  }
  return events.length;
}
