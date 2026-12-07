import { requireOptionalNativeModule } from 'expo';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting, setSetting } from '@/db';
import { addDays, startOfWeek, ymd } from '@/lib/dates';
import {
  handInTime,
  homeworkTask,
  markSchoolWork,
  schoolLessons,
  untisDate,
  type SchoolLesson,
  type UntisExam,
  type UntisHomework,
  type UntisLesson,
  type UntisTimegrid,
} from '@/lib/untis';

export type UntisLogin = { server: string; school: string; user: string };
export type UntisStatus = { at: string; error: string | null; lessons: number; homework: number };

const LOGIN_KEY = 'webuntis_login';
const STATUS_KEY = 'webuntis_status';
const GRID_KEY = 'webuntis_timegrid';
const PASSWORD_KEY = 'webuntis_password'; // iOS Keychain, never in SQLite
export const WEEKS = 4; // this week + 3 ahead
export const PAST_WEEKS = 4; // weeks back the School week screen can show

// expo-secure-store is native: dev builds made before it was added lack it. There WebUntis stays off instead of the
// whole app failing to start (a top-level import throws when the native module is missing).
const SecureStore: typeof import('expo-secure-store') | null = requireOptionalNativeModule('ExpoSecureStore')
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('expo-secure-store')
  : null;
const NEEDS_BUILD = 'WebUntis needs a newer app build (the password is kept in the iPhone Keychain).';
export const untisAvailable = !!SecureStore;

/** A stored lesson: start/end are local "YYYY-MM-DDTHH:MM". */
export type Lesson = Omit<SchoolLesson, 'start' | 'end'> & { id: number; start: string; end: string };

/** Lessons of one day (YYYY-MM-DD), for Today. */
export const lessonsForDay = (db: SQLiteDatabase, day: string) => lessonsBetween(db, day, day);

/** Lessons from day `from` to day `to` (YYYY-MM-DD, both included), in time order. */
export async function lessonsBetween(db: SQLiteDatabase, from: string, to: string) {
  const rows = await db.getAllAsync<{ id: number; title: string; start: string; end: string; data: string | null }>(
    "SELECT id, title, start, end, data FROM events WHERE type = 'class' AND substr(start, 1, 10) BETWEEN ? AND ? ORDER BY start",
    from,
    to,
  );
  // lessons synced before exams/homework existed lack those fields
  return rows.map(
    ({ id, title, start, end, data }) => ({ short: '', exam: null, homework: [], also: [], ...(JSON.parse(data ?? '{}') as Partial<SchoolLesson>), id, subject: title, start, end }) as Lesson,
  );
}

const syncedListeners = new Set<() => void>();
/** Called after each successful sync, so Today can reload. Returns unsubscribe. */
export function onUntisSynced(cb: () => void) {
  syncedListeners.add(cb);
  return () => {
    syncedListeners.delete(cb);
  };
}

export const getUntisLogin = (db: SQLiteDatabase) => getSetting<UntisLogin | null>(db, LOGIN_KEY, null);
export const getUntisStatus = (db: SQLiteDatabase) => getSetting<UntisStatus | null>(db, STATUS_KEY, null);
/** The school's periods per weekday, saved on each sync (the week screen's time column). */
export const getUntisTimegrid = (db: SQLiteDatabase) => getSetting<UntisTimegrid>(db, GRID_KEY, []);
export const hasUntisPassword = async () => !!(await SecureStore?.getItemAsync(PASSWORD_KEY));

/** "https://mese.webuntis.com/WebUntis/?school=x" → "mese.webuntis.com" */
export const cleanServer = (s: string) => s.trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0].toLowerCase();

export async function saveUntisLogin(db: SQLiteDatabase, login: UntisLogin, password?: string) {
  await setSetting(db, LOGIN_KEY, { ...login, server: cleanServer(login.server), school: login.school.trim(), user: login.user.trim() });
  if (password) {
    if (!SecureStore) throw new Error(NEEDS_BUILD);
    await SecureStore.setItemAsync(PASSWORD_KEY, password);
  }
}

export async function forgetUntis(db: SQLiteDatabase) {
  await SecureStore?.deleteItemAsync(PASSWORD_KEY);
  await db.runAsync('DELETE FROM settings WHERE key IN (?, ?, ?)', LOGIN_KEY, STATUS_KEY, GRID_KEY);
}

type Session = { base: string; school: string; cookie: string; personId: number; personType: number };

/** fetch → JSON with a timeout and errors a person can act on (offline, wrong server, not WebUntis). */
async function getJson(url: string, init: RequestInit = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000); // a stalled school server must not spin forever
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: ctrl.signal });
    } catch {
      throw new Error(ctrl.signal.aborted ? 'WebUntis did not answer. Try again later.' : 'Offline. Today shows the last synced timetable.');
    }
    if (!res.ok) throw new Error(`WebUntis answered ${res.status}. Check the server name.`);
    try {
      return await res.json();
    } catch {
      throw new Error("This server doesn't answer like WebUntis. Check the server and school name.");
    }
  } finally {
    clearTimeout(timer);
  }
}

async function rpc<T>(s: Pick<Session, 'base' | 'school'> & { cookie?: string }, method: string, params: object): Promise<T> {
  const json = await getJson(`${s.base}/WebUntis/jsonrpc.do?school=${encodeURIComponent(s.school)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(s.cookie ? { Cookie: s.cookie } : {}) },
    body: JSON.stringify({ id: 'aio', method, params, jsonrpc: '2.0' }),
  });
  if (json.error) {
    // -8504 bad credentials, -8500 unknown school (WebUntis JSON-RPC codes)
    if (json.error.code === -8504) throw new Error('Wrong username or password.');
    if (json.error.code === -8500) throw new Error('School not found. Check the school name.');
    throw new Error(json.error.message ?? 'WebUntis error');
  }
  return json.result as T;
}

async function login(l: UntisLogin, password: string): Promise<Session> {
  const base = `https://${l.server}`;
  const r = await rpc<{ sessionId: string; personId: number; personType: number }>({ base, school: l.school }, 'authenticate', {
    user: l.user,
    password,
    client: 'aio',
  });
  if (!r?.sessionId) throw new Error('Login failed. Check school, username and password.');
  return { base, school: l.school, cookie: `JSESSIONID=${r.sessionId}; schoolname="_${btoa(l.school)}"`, personId: r.personId, personType: r.personType };
}

const timetable = (s: Session, from: Date, to: Date) =>
  rpc<UntisLesson[]>(s, 'getTimetable', {
    options: {
      element: { id: s.personId, type: s.personType },
      startDate: untisDate(from),
      endDate: untisDate(to),
      showInfo: true,
      showSubstText: true,
      showLsText: true,
      roomFields: ['id', 'name', 'longname'],
      subjectFields: ['id', 'name', 'longname'],
      teacherFields: ['id', 'name', 'longname'],
    },
  });

/** Some schools hide homework from students: then this is null and only the timetable syncs. */
async function homework(s: Session, from: Date, to: Date) {
  const json = await getJson(`${s.base}/WebUntis/api/homeworks/lessons?startDate=${untisDate(from)}&endDate=${untisDate(to)}`, {
    headers: { Cookie: s.cookie },
  }).catch(() => null);
  const data = json?.data as { homeworks?: UntisHomework[]; lessons?: { id: number; subject: string }[] } | undefined;
  return data?.homeworks ? { homeworks: data.homeworks, lessons: data.lessons ?? [] } : null;
}

type WeeklyPeriod = {
  date: number;
  startTime: number;
  endTime: number;
  cellState?: string;
  is?: { exam?: boolean };
  exam?: { name?: string };
  elements?: { type: number; id: number }[]; // type 3 = subject, 4 = room
};
type WeeklyElement = { type: number; id: number; name?: string; longName?: string };

/** The exam periods Untis' own timetable marks (weekly web data, `is.exam`), as exams with their subject. One request per week; [] on failure. */
async function weeklyExams(s: Session, from: Date, weeks: number): Promise<UntisExam[]> {
  const pages = await Promise.all(
    Array.from({ length: weeks }, (_, i) =>
      getJson(`${s.base}/WebUntis/api/public/timetable/weekly/data?elementType=${s.personType}&elementId=${s.personId}&date=${ymd(addDays(from, i * 7))}&formatId=1`, {
        headers: { Cookie: s.cookie },
      }).catch(() => null),
    ),
  );
  return pages.flatMap((json) => {
    const data = json?.data?.result?.data;
    const names = new Map(((data?.elements ?? []) as WeeklyElement[]).map((e) => [`${e.type}:${e.id}`, e.name ?? e.longName ?? '']));
    const nameOf = (p: WeeklyPeriod, type: number) =>
      (p.elements ?? []).filter((e) => e.type === type).map((e) => names.get(`${type}:${e.id}`)).filter(Boolean).join(', ') || undefined;
    return Object.values((data?.elementPeriods ?? {}) as Record<string, WeeklyPeriod[]>)
      .flat()
      .filter((p) => p.is?.exam || p.cellState === 'EXAM')
      .map((p) => ({ examDate: p.date, startTime: p.startTime, endTime: p.endTime, name: p.exam?.name || 'Exam', subject: nameOf(p, 3), room: nameOf(p, 4) }));
  });
}

/** Exams (Klassenarbeiten); [] when the school hides them. */
async function exams(s: Session, from: Date, to: Date): Promise<UntisExam[]> {
  const q = `startDate=${untisDate(from)}&endDate=${untisDate(to)}&studentId=${s.personId}&klasseId=-1&withGrades=false`;
  const json = await getJson(`${s.base}/WebUntis/api/exams?${q}`, { headers: { Cookie: s.cookie } }).catch(() => null);
  return json?.data?.exams ?? [];
}

let running:Promise<UntisStatus | null> | null = null;

/** Lessons for the past 4 weeks, this week and 3 more (with exams and due homework marked) → the events table; homework → tasks. Records the result for the WebUntis screen.
 * A sync already running (app opened, then Sync tapped) is joined, not started twice. */
export function syncUntis(db: SQLiteDatabase): Promise<UntisStatus | null> {
  running ??= runSync(db).finally(() => {
    running = null;
  });
  return running;
}

async function runSync(db: SQLiteDatabase): Promise<UntisStatus | null> {
  const l = await getUntisLogin(db);
  const password = l && (await SecureStore?.getItemAsync(PASSWORD_KEY));
  if (!l || !password) return null;
  let status: UntisStatus;
  try {
    const s = await login(l, password);
    try {
      const from = addDays(startOfWeek(new Date()), -PAST_WEEKS * 7); // whole weeks, for the School week screen
      const to = addDays(startOfWeek(new Date()), WEEKS * 7 - 1);
      const [lessons, grid, hw, listed, marked] = await Promise.all([
        timetable(s, from, to),
        rpc<UntisTimegrid>(s, 'getTimegridUnits', {}).catch(() => []),
        homework(s, from, to),
        exams(s, from, to),
        weeklyExams(s, from, PAST_WEEKS + WEEKS),
      ]);
      const ex = [...marked, ...listed]; // the exam list's names win (applied last)
      if (grid.length) await setSetting(db, GRID_KEY, grid);
      const subjectOf = new Map((hw?.lessons ?? []).map((x) => [x.id, x.subject]));
      const periods = schoolLessons(lessons, grid, (ps) => markSchoolWork(ps, hw?.homeworks ?? [], subjectOf, ex));
      await writeLessons(db, periods, addDays(to, 1));
      const n = hw ? await writeHomework(db, hw, periods) : 0;
      status = { at: new Date().toISOString(), error: null, lessons: lessons.length, homework: n };
    } finally {
      rpc(s, 'logout', {}).catch(() => {});
    }
  } catch (e) {
    status = { at: new Date().toISOString(), error: e instanceof Error ? e.message : String(e), lessons: 0, homework: 0 };
  }
  await setSetting(db, STATUS_KEY, status);
  if (!status.error) syncedListeners.forEach((cb) => cb());
  return status;
}

/** Replaces every stored lesson before `to` with the fresh timetable (which starts at the oldest week shown). */
async function writeLessons(db: SQLiteDatabase, lessons: SchoolLesson[], to: Date) {
  await db.withTransactionAsync(async () => {
    // everything before `from` too: lessons older than the oldest week shown aren't kept
    await db.runAsync("DELETE FROM events WHERE type = 'class' AND start < ?", localIso(to));
    for (const { subject, start, end, ...rest } of lessons)
      await db.runAsync("INSERT INTO events (type, title, start, end, data) VALUES ('class', ?, ?, ?, ?)", subject, localIso(start), localIso(end), JSON.stringify(rest));
  });
}

/** 2026-12-03T07:45 in local time, so substr(start, 1, 10) is the local day. */
const localIso = (d: Date) => `${ymd(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Homework not handed in yet becomes a task, due the day before; known homework updates title/notes/due but keeps your done
 * state. A task with a time keeps that day (the timeline shows a task on its due day), unless the time is now too late: then
 * the time goes and the scheduler places it again. Once the hand-in lesson has started, an open task is removed (WebUntis
 * still has it); ticked-off ones stay in history. */
async function writeHomework(db: SQLiteDatabase, data: { homeworks: UntisHomework[]; lessons: { id: number; subject: string }[] }, periods: SchoolLesson[]) {
  const now = new Date();
  const today = ymd(now);
  const subjectOf = new Map(data.lessons.map((x) => [x.id, x.subject]));
  let upcoming = 0;
  for (const hw of data.homeworks) {
    const t = homeworkTask(hw, subjectOf.get(hw.lessonId), today);
    const row = await db.getFirstAsync<{ id: number; start: string | null; auto: number | null }>('SELECT id, start, auto FROM tasks WHERE external_id = ?', t.externalId);
    const handIn = handInTime(hw, periods);
    if (handIn <= now) {
      if (row) await db.runAsync('DELETE FROM tasks WHERE id = ? AND done = 0', row.id);
      continue;
    }
    upcoming++;
    if (row) {
      const day = row.start ? ymd(new Date(row.start)) : null;
      // the scheduler's time is now too late: place it again
      const unplace = !!day && row.auto !== 0 && (day > t.due || new Date(row.start!) >= handIn);
      await db.runAsync(
        'UPDATE tasks SET title=?, notes=?, deadline=?, due=?, start=?, auto=? WHERE id=?',
        t.title,
        t.notes,
        handIn.toISOString(),
        day && !unplace ? day : t.due,
        unplace ? null : row.start,
        unplace ? null : row.auto,
        row.id,
      );
    } else if (!hw.completed)
      await db.runAsync("INSERT INTO tasks (title, notes, due, deadline, source, external_id) VALUES (?,?,?,?,'webuntis',?)", t.title, t.notes, t.due, handIn.toISOString(), t.externalId);
  }
  return upcoming;
}
