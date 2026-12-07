// Pure WebUntis helpers (no network, no native modules) so scripts/selfcheck.ts can test them.

type Named = { id: number; name: string; longname?: string; orgname?: string };
export type UntisLesson = {
  id: number;
  date: number; // yyyyMMdd
  startTime: number; // Hmm, e.g. 745
  endTime: number;
  su?: Named[];
  ro?: Named[];
  te?: Named[];
  code?: 'cancelled' | 'irregular';
  substText?: string;
  info?: string;
  lstext?: string;
  lstype?: 'ls' | 'oh' | 'sb' | 'bs' | 'ex'; // ex = exam
};
export type UntisHomework = { id: number; lessonId: number; dueDate: number; text: string; remark?: string; completed: boolean };
/** REST api/exams entry. */
export type UntisExam = { examDate: number; startTime: number; endTime: number; name?: string; examType?: string; subject?: string; room?: string; text?: string };
/** getTimegridUnits: per weekday (1 = Sunday … 7 = Saturday) the school's periods. */
export type UntisTimegrid = { day: number; timeUnits: { name: string; startTime: number; endTime: number }[] }[];

export type LessonState = 'cancelled' | 'changed' | null;
export type SchoolLesson = {
  subject: string;
  short: string; // subject code, e.g. "D"
  start: Date;
  end: Date;
  period: string; // "3", "5–6" for a double period, "" when the timegrid has no match
  room: string;
  wasRoom: string; // planned room when it was swapped
  teacher: string;
  state: LessonState;
  tag: string | null; // short reason for a change: Room, Sub (other teacher), Changed
  notes: string; // WebUntis' change text and info, shown on tap
  exam: string | null; // exam name when this lesson is an exam
  homework: string[]; // homework due in this lesson
  also: string[]; // less important lessons in the same slot, which this one hides
};

/** Date → 20261203 */
export const untisDate = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/** 20261203 → 2026-12-03 */
export const untisYmd = (n: number) => {
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
};

/** 20261203 + 745 → local Date 2026-12-03 07:45 */
export const untisTime = (date: number, time: number) => {
  const s = String(date);
  return new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), Math.floor(time / 100), time % 100);
};

/** "EvA z.H." (eigenverantwortliches Arbeiten zu Hause): the room "z.H." / "zu Hause" or the word EvA, not names that merely start with it. */
export const isEva = (room: string) => /^eva\b|^z\.?\s*h\.?$|zu\s*hause/i.test(room.trim());

// "---" is WebUntis for "no teacher"
const names = (list: Named[] | undefined) => (list ?? []).map((x) => x.name).filter((n) => n && !/^-+$/.test(n)).join(', ');
const swapped = (list: Named[] | undefined) => (list ?? []).filter((x) => x.orgname && x.orgname !== x.name);

export function toLesson(l: UntisLesson, grid: UntisTimegrid = []): SchoolLesson {
  const start = untisTime(l.date, l.startTime);
  const units = grid.find((g) => g.day === start.getDay() + 1)?.timeUnits ?? [];
  // Some schools cancel a period by moving it to the room "EvA z.h." (self-study at home) instead of marking it cancelled.
  const eva = (l.ro ?? []).some((r) => isEva(r.name) || isEva(r.longname ?? ''));
  const roomSwap = eva ? [] : swapped(l.ro);
  const teacherSwap = swapped(l.te);
  const state: LessonState =
    l.code === 'cancelled' || eva ? 'cancelled' : l.code === 'irregular' || roomSwap.length || teacherSwap.length ? 'changed' : null;
  return {
    subject: l.su?.[0]?.longname || l.su?.[0]?.name || l.lstext || 'Lesson',
    short: l.su?.[0]?.name || '',
    start,
    end: untisTime(l.date, l.endTime),
    period: units.find((u) => u.startTime === l.startTime)?.name ?? '',
    room: names(l.ro),
    wasRoom: roomSwap.map((r) => r.orgname).join(', '),
    teacher: names(l.te),
    state,
    tag: state === 'cancelled' ? 'Cancelled' : state !== 'changed' ? null : roomSwap.length ? 'Room' : teacherSwap.length ? 'Sub' : 'Changed',
    notes: [l.substText, l.info].filter(Boolean).join('\n'),
    // schools mark exams as lesson type "ex", or only in the lesson's text ("Klausur", "Klassenarbeit")
    exam: l.lstype === 'ex' ? l.lstext || 'Exam' : /klausur|klassenarbeit|pr[uü]fung/i.test(`${l.lstext} ${l.substText} ${l.info}`) ? 'Klausur' : null,
    homework: [],
    also: [],
  };
}

const taught = (l: SchoolLesson) => l.state !== 'cancelled';
const same = (a: SchoolLesson, b: SchoolLesson) =>
  a.subject === b.subject &&
  a.exam === b.exam &&
  // an exam over several periods is one block, even when the supervising teacher or room changes between them
  ((!!a.exam && taught(a) && taught(b)) || (a.room === b.room && a.teacher === b.teacher && a.state === b.state && a.notes === b.notes));
const join = (a: string, b: string, sep: string) => [...new Set([...a.split(sep), ...b.split(sep)].filter(Boolean))].join(sep);

/** exam > change (substitution, room swap) > regular lesson > cancelled */
const rank = (l: SchoolLesson) => (l.exam && l.state !== 'cancelled' ? 3 : l.state === 'changed' ? 2 : l.state === 'cancelled' ? 0 : 1);
const overlaps = (a: SchoolLesson, b: SchoolLesson) => a.start < b.end && b.start < a.end;
const course = (l: SchoolLesson) => `${l.short || l.subject}|${l.teacher}`;
const describe = (l: SchoolLesson) => [l.subject, l.state === 'cancelled' ? 'cancelled' : l.exam ? `exam: ${l.exam}` : '', l.room].filter(Boolean).join(' · ');

/**
 * Like Untis: where periods overlap (a cancelled lesson and its substitute, an exam over a lesson, a one-off event), the most
 * important one takes the slot and the others are listed in its `also`. Ties go to the course you have most often (your regular one).
 */
function topOfSlots(ls: SchoolLesson[]) {
  const often = new Map<string, number>();
  for (const l of ls) often.set(course(l), (often.get(course(l)) ?? 0) + 1);
  const order = [...ls].sort((a, b) => rank(b) - rank(a) || often.get(course(b))! - often.get(course(a))! || a.start.getTime() - b.start.getTime());
  const shown: SchoolLesson[] = [];
  for (const l of order) {
    const top = shown.find((s) => overlaps(s, l));
    if (top) top.also.push(describe(l));
    else shown.push(l);
  }
  return shown;
}

/**
 * Lessons in time order. Per period the most important lesson wins (see topOfSlots); then back-to-back periods of the same
 * lesson (double periods) become one, e.g. period "1–2". `mark` sees the single periods first (exams, homework).
 */
export function schoolLessons(lessons: UntisLesson[], grid: UntisTimegrid = [], mark?: (periods: SchoolLesson[]) => void): SchoolLesson[] {
  const periods = lessons.map((l) => toLesson(l, grid));
  mark?.(periods);
  const sorted = topOfSlots(periods).sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: SchoolLesson[] = [];
  for (const e of sorted) {
    // the period of the same lesson that ends ≤ 10 min before (a short break inside a double lesson); an exam runs
    // through the big break too (≤ 30 min)
    const prev = out.findLast((p) => {
      const gapMin = (e.start.getTime() - p.end.getTime()) / 60000;
      return gapMin >= 0 && gapMin <= (p.exam ? 30 : 10) && same(p, e);
    });
    if (prev) {
      prev.end = e.end;
      if (prev.period && e.period) prev.period = `${prev.period.split('–')[0]}–${e.period}`;
      prev.homework.push(...e.homework);
      prev.room = join(prev.room, e.room, ', ');
      prev.teacher = join(prev.teacher, e.teacher, ', ');
      prev.notes = join(prev.notes, e.notes, '\n');
      for (const a of e.also) if (!prev.also.includes(a)) prev.also.push(a);
    } else out.push({ ...e, homework: [...e.homework], also: [...e.also] });
  }
  return out;
}

/**
 * Homework → task fields. Title: "Subject: first line of the text". The task is due the day before the homework
 * (that's when it gets done), but never before `today` (YYYY-MM-DD), so homework due today shows today, not overdue.
 */
export function homeworkTask(hw: UntisHomework, subject: string | undefined, today: string) {
  const first = hw.text.split('\n')[0].trim();
  const dueDay = untisTime(hw.dueDate, 0);
  const before = untisYmd(untisDate(new Date(dueDay.getFullYear(), dueDay.getMonth(), dueDay.getDate() - 1)));
  const handIn = dueDay.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return {
    externalId: `untis:hw:${hw.id}`,
    title: subject ? `${subject}: ${first}` : first,
    notes: [`Due ${handIn}`, hw.text.trim(), hw.remark?.trim()].filter(Boolean).join('\n\n'),
    due: before < today ? today : before,
    dueDate: untisYmd(hw.dueDate), // the day it's handed in
  };
}

/** When homework is handed in: the start of the lesson markSchoolWork put it on, else 08:00 on its due date. */
export function handInTime(hw: UntisHomework, lessons: SchoolLesson[]) {
  const text = [hw.text.trim(), hw.remark?.trim()].filter(Boolean).join('\n'); // as markSchoolWork stores it
  const l = lessons.find((x) => untisDate(x.start) === hw.dueDate && x.homework.includes(text));
  return l ? l.start : untisTime(hw.dueDate, 800);
}

const norm = (x = '') => x.trim().toLowerCase();

/**
 * Marks exams and due homework on the lessons (mutates them). Homework goes to the first lesson of its subject on the due
 * date (`subjectOf` maps the homework's lessonId to the subject WebUntis names); an exam marks every lesson it overlaps.
 */
export function markSchoolWork(lessons: SchoolLesson[], homeworks: UntisHomework[], subjectOf: Map<number, string>, exams: UntisExam[]) {
  const onDay = (date: number) => lessons.filter((l) => untisDate(l.start) === date);
  for (const hw of homeworks) {
    const sub = norm(subjectOf.get(hw.lessonId));
    const of = onDay(hw.dueDate)
      .filter((x) => sub && (norm(x.short) === sub || norm(x.subject) === sub))
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    const l = of.find((x) => x.state !== 'cancelled') ?? of[0];
    l?.homework.push([hw.text.trim(), hw.remark?.trim()].filter(Boolean).join('\n'));
  }
  for (const ex of exams) {
    const from = untisTime(ex.examDate, ex.startTime).getTime();
    const to = untisTime(ex.examDate, ex.endTime).getTime();
    const name = ex.name || ex.examType || 'Exam';
    const over = onDay(ex.examDate).filter((l) => l.state !== 'cancelled' && l.start.getTime() < to && l.end.getTime() > from);
    if (!ex.subject) {
      for (const l of over) l.exam = name; // no subject given: every lesson it overlaps
      continue;
    }
    // only the exam's subject is the exam
    const own = over.filter((l) => sameSubject(l, ex.subject!));
    // the exam list also has other courses' exams (another group of the subject): none of your lessons of it in that time, not yours
    if (!own.length) continue;
    for (const l of own) l.exam = name;
    const foreign = over.filter((l) => !own.includes(l));
    if (!foreign.length) continue;
    // it also runs over lessons of other subjects: one exam block for the whole exam time takes their slots (it outranks
    // them in topOfSlots, so they end up under "+1") and absorbs the subject's own periods
    // the subject's names, room and teacher from its lesson
    const model = own[0];
    const block: SchoolLesson = {
      ...foreign[0],
      subject: model.subject,
      short: model.short,
      start: new Date(from),
      end: new Date(to),
      period: '',
      room: ex.room ?? model.room,
      wasRoom: '',
      teacher: model.teacher,
      state: null,
      tag: null,
      notes: '',
      exam: name,
      homework: own.flatMap((o) => o.homework),
      also: [],
    };
    for (const o of own) lessons.splice(lessons.indexOf(o), 1);
    lessons.push(block);
  }
  return lessons;
}

/** "M  G1" matches "M G1", "m" and "Mathematik" (the subject's short or long name; extra words like the group don't count). */
const words = (x: string) => norm(x).split(/\s+/);
const sameSubject = (l: SchoolLesson, subject: string) =>
  [l.short, l.subject].some((n) => {
    const [a, b] = [words(n ?? ''), words(subject)];
    // "EK L1" and "EK L2" are different courses; "EK" matches either
    return !!n && (a.join(' ') === b.join(' ') || (a[0] === b[0] && (a.length === 1 || b.length === 1)));
  });

/**
 * The day Today's School section shows: today while a lesson that isn't cancelled is still running or to come, else the next
 * day with lessons (a weekend shows Monday). `lessons` in time order, start/end local "YYYY-MM-DDTHH:MM".
 */
export function nextSchoolDay<T extends { start: string; end: string; state: LessonState }>(lessons: T[], now: Date): T[] {
  const today = untisYmd(untisDate(now));
  const left = lessons.some((l) => l.start.slice(0, 10) === today && l.state !== 'cancelled' && new Date(l.end) > now);
  const day = lessons.find((l) => l.start.slice(0, 10) > today || (left && l.start.slice(0, 10) === today))?.start.slice(0, 10);
  return lessons.filter((l) => l.start.slice(0, 10) === day);
}
