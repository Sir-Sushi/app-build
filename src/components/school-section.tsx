import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { Led } from '@/components/led';
import { SectionHead } from '@/components/section-head';
import { addDays, fmtShortDay, fmtTime, ymd } from '@/lib/dates';
import { lessonLook } from '@/lib/lesson-look';
import { font, lessonColors, orange, paper, radius, space, type } from '@/lib/theme';
import { isEva, nextSchoolDay } from '@/lib/untis';
import { getUntisLogin, lessonsBetween, onUntisSynced, WEEKS, type Lesson } from '@/webuntis';

/**
 * The next school day's timetable from WebUntis as one glass panel (DESIGN.md, School section): today until its last lesson
 * ends, then the next day with lessons. Period, subject, room · teacher, times.
 * The lesson on now is tinted with a lit LED; changes and cancellations carry an outlined tag; cancelled lessons are struck through.
 */
export function SchoolSection({ now }: { now: Date }) {
  const db = useSQLiteContext();
  const [linked, setLinked] = useState(false);
  const [ahead, setAhead] = useState<Lesson[]>([]);
  useEffect(() => {
    getUntisLogin(db).then((l) => setLinked(!!l));
  }, [db]);
  const load = useCallback(() => {
    const today = new Date();
    lessonsBetween(db, ymd(today), ymd(addDays(today, WEEKS * 7))).then(setAhead);
  }, [db]);
  useFocusEffect(load);
  useEffect(() => onUntisSynced(load), [load]);

  const lessons = nextSchoolDay(ahead, now);
  if (!lessons.length && !linked) return null;
  const taught = lessons.filter((l) => l.state !== 'cancelled');
  const day = lessons.length ? new Date(lessons[0].start) : null;
  const when = !day ? '' : ymd(day) === ymd(now) ? '' : ymd(day) === ymd(addDays(now, 1)) ? 'Tomorrow' : fmtShortDay(day);
  const span = taught.length ? `${fmtTime(new Date(taught[0].start))}–${fmtTime(new Date(taught[taught.length - 1].end))}` : 'all cancelled';
  const meta = !day ? 'No lessons ahead' : !when ? `Ends ${fmtTime(new Date(taught[taught.length - 1].end))}` : span;
  const longDay = day?.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <>
      <SectionHead title="School" meta={meta} />
      <Glass style={{ marginHorizontal: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>
        {when ? (
          // not today: a dark band says these lessons are the next school day's
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`Up next: ${when === 'Tomorrow' ? 'tomorrow, ' : ''}${longDay}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 36, paddingHorizontal: space.m, backgroundColor: paper.ink }}
          >
            <SymbolView name="arrow.forward.circle.fill" size={16} tintColor={orange.top} />
            <Text numberOfLines={1} style={{ ...type.caps, fontFamily: font.capsBold, color: paper.displayText, flexShrink: 1 }}>
              Up next · {when === 'Tomorrow' ? 'Tomorrow, ' : ''}
              {longDay}
            </Text>
          </View>
        ) : null}
        {lessons.map((l) => (
          <LessonRow key={l.id} lesson={l} now={now} last={false} />
        ))}
        {/* router.push, not <Link asChild>: Link's slot drops a function style, which stacked this row vertically */}
        <Pressable
          onPress={() => router.push('/school-week')}
          accessibilityRole="button"
          accessibilityLabel="Week timetable"
          accessibilityHint="Exams, homework and changes for this week and the next three"
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            minHeight: 52,
            paddingHorizontal: space.m,
            backgroundColor: pressed ? 'rgba(0,0,0,0.05)' : 'transparent',
          })}
        >
          <View style={{ width: 30, alignItems: 'center' }}>
            <View style={{ width: 28, height: 28, borderRadius: radius.s, borderCurve: 'continuous', backgroundColor: orange.base, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="calendar" size={15} weight="semibold" tintColor="#FFFFFF" />
            </View>
          </View>
          <Text style={{ ...type.item, flex: 1 }}>Week timetable</Text>
          <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={paper.mute} />
        </Pressable>
      </Glass>
    </>
  );
}

function LessonRow({ lesson: l, now, last }: { lesson: Lesson; now: Date; last: boolean }) {
  const start = new Date(l.start);
  const end = new Date(l.end);
  const cancelled = l.state === 'cancelled';
  const live = !cancelled && start <= now && end > now;
  const past = end <= now;
  const sub = cancelled ? (isEva(l.room) ? `${l.room} · work at home` : '') : [l.wasRoom ? `${l.room} (was ${l.wasRoom})` : l.room, l.teacher].filter(Boolean).join(' · ');
  const times = `${fmtTime(start)}–${fmtTime(end)}`;
  const hw = l.homework.length > 0;
  const { kind, label: tag, colors: c } = lessonLook(l);
  const label = [l.period && `Period ${l.period}`, l.subject, live && 'now', tag && `${kind === 'change' ? 'changed: ' : ''}${tag}`, sub, times, hw && 'has homework'].filter(Boolean).join(', ');
  // the change note, exam, homework and hidden lessons are the details not already on the row
  const detail = [l.exam && `Exam: ${l.exam}`, hw && `Homework\n${l.homework.join('\n\n')}`, l.notes, l.also.length && `Also in this slot\n${l.also.join('\n')}`]
    .filter(Boolean)
    .join('\n\n');

  return (
    <Pressable
      onPress={detail ? () => Alert.alert(l.subject, `${times}${sub ? ` · ${sub}` : ''}\n\n${detail}`) : undefined}
      disabled={!detail}
      accessibilityRole={detail ? 'button' : 'text'}
      accessibilityLabel={label}
      accessibilityHint={detail ? 'Shows homework and notes' : undefined}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        minHeight: 52,
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: paper.hair,
        backgroundColor: pressed ? 'rgba(0,0,0,0.04)' : live ? 'rgba(238,90,36,0.09)' : 'transparent',
        opacity: past && !live ? 0.55 : 1,
      })}
    >
      <View style={{ width: 30, alignItems: 'center', gap: 4 }}>
        <Text style={{ ...type.time, fontSize: 13, color: live ? orange.edge : paper.mute }}>{l.period || '–'}</Text>
        {live ? <Led on /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Text
            numberOfLines={1}
            style={{ ...type.item, flexShrink: 1, color: cancelled ? paper.faint : paper.ink, textDecorationLine: cancelled ? 'line-through' : 'none' }}
          >
            {l.subject}
          </Text>
          {tag ? (
            <Text
              style={{
                ...type.caps,
                fontFamily: font.capsBold,
                fontSize: 11,
                color: c.label,
                backgroundColor: c.face,
                borderWidth: 1,
                borderStyle: kind === 'off' ? 'dashed' : 'solid',
                borderColor: c.edge,
                borderRadius: 4,
                overflow: 'hidden',
                paddingHorizontal: 4,
              }}
            >
              {tag}
            </Text>
          ) : null}
          {hw ? (
            <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: lessonColors.homework, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="book.closed.fill" size={10} tintColor="#FFFFFF" />
            </View>
          ) : null}
        </View>
        {sub ? (
          <Text numberOfLines={1} style={type.small}>
            {sub}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={{ ...type.time, fontSize: 13, color: paper.mute }}>{fmtTime(start)}</Text>
        <Text style={{ ...type.time, fontSize: 13, color: paper.mute }}>{fmtTime(end)}</Text>
      </View>
    </Pressable>
  );
}
