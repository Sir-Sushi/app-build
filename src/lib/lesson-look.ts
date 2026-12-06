import { lessonColors } from '@/lib/theme';
import { isEva, type SchoolLesson } from '@/lib/untis';

export type LessonKind = Exclude<keyof typeof lessonColors, 'homework'>;

/** Which state a lesson shows in (one colour per state) and its short label: EXAM, HOME, OFF, ROOM, SUB, CHANGED, or none. */
export function lessonLook(l: Pick<SchoolLesson, 'state' | 'exam' | 'room' | 'tag'>) {
  const kind: LessonKind =
    l.state === 'cancelled' ? (isEva(l.room) ? 'home' : 'off') : l.exam ? 'exam' : l.state === 'changed' ? 'change' : 'normal';
  const label = { exam: 'Exam', home: 'Home', off: 'Off', change: l.tag ?? 'Changed', normal: null }[kind];
  return { kind, label, colors: lessonColors[kind] };
}
