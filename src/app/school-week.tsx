import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Glass } from '@/components/glass';
import { LessonCell } from '@/components/lesson-cell';
import { JARVIS_ROOM } from '@/components/jarvis-key';
import { PaperTitle } from '@/components/section-head';
import { addDays, fmtAgo, fmtShortDay, sameDay, startOfWeek, ymd } from '@/lib/dates';
import { type LessonKind } from '@/lib/lesson-look';
import { font, lessonColors, orange, paper, radius, space, type } from '@/lib/theme';
import { getUntisStatus, getUntisTimegrid, lessonsBetween, onUntisSynced, syncUntis, PAST_WEEKS, WEEKS, type Lesson } from '@/webuntis';

const PX_PER_MIN = 1.3; // a 45 min period ≈ 58 pt: subject, room, status label
const TIME_COL = 40;

/** The WebUntis timetable by week: 4 weeks back to 3 ahead (swipe or arrows), exams, cancellations and homework marked. */
export default function SchoolWeek() {
  const db = useSQLiteContext();
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollViewInstance>(null);
  // Saturday and Sunday open on next week: this week's school is over
  const [home] = useState(() => (new Date().getDay() % 6 === 0 ? 1 : 0));
  const [week, setWeek] = useState(home);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [synced, setSynced] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [periods, setPeriods] = useState<Period[]>([]);
  const now = new Date();
  const first = startOfWeek(now);

  const load = useCallback(async () => {
    const thisWeek = startOfWeek(new Date());
    setLessons(await lessonsBetween(db, ymd(addDays(thisWeek, -PAST_WEEKS * 7)), ymd(addDays(thisWeek, WEEKS * 7 - 1))));
    const s = await getUntisStatus(db);
    setSynced(s?.error ?? (s ? `Synced ${fmtAgo(new Date(s.at))}` : null));
    const grid = await getUntisTimegrid(db);
    const toMin = (t: number) => Math.floor(t / 100) * 60 + (t % 100);
    const seen = new Map(grid.flatMap((g) => g.timeUnits).map((u) => [u.startTime, { start: toMin(u.startTime), end: toMin(u.endTime) }]));
    setPeriods([...seen.values()].sort((a, b) => a.start - b.start));
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => onUntisSynced(load), [load]);

  const refresh = async () => {
    setRefreshing(true);
    await syncUntis(db);
    await load();
    setRefreshing(false);
  };

  // week: 0 = this week, negative = past; page = week + PAST_WEEKS
  const pick = (i: number) => {
    const w = Math.min(Math.max(i, -PAST_WEEKS), WEEKS - 1);
    setWeek(w);
    pager.current?.scrollTo({ x: (w + PAST_WEEKS) * width, animated: true });
  };
  const weekLabel = (i: number) =>
    i === 0 ? 'This week' : i === -1 ? 'Last week' : i === 1 ? 'Next week' : i < 0 ? `${-i} weeks ago` : `In ${i} weeks`;
  const weeks = Array.from({ length: PAST_WEEKS + WEEKS }, (_, p) => p - PAST_WEEKS);
  const weekDaysOf = (i: number) => {
    const monday = addDays(first, i * 7);
    const own = (lessons ?? []).filter((l) => new Date(l.start) >= monday && new Date(l.start) < addDays(monday, 7));
    const hasWeekend = own.some((l) => new Date(l.start).getDay() % 6 === 0);
    return { own, days: Array.from({ length: hasWeekend ? 7 : 5 }, (_, d) => addDays(monday, d)) };
  };
  const shown = weekDaysOf(week).days;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: paper.body }}
      contentContainerStyle={{ paddingBottom: JARVIS_ROOM }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
    >
      <PaperTitle title="School" left={synced ?? undefined} rightMeta={`${fmtShortDay(shown[0])} – ${fmtShortDay(shown[shown.length - 1])}`} />

      <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: space.s, marginTop: space.s }}>
        <WeekArrow dir="left" disabled={week <= -PAST_WEEKS} onPress={() => pick(week - 1)} />
        <Text accessibilityRole="header" style={{ ...type.section, flex: 1, textAlign: 'center' }}>
          {weekLabel(week)}
        </Text>
        <WeekArrow dir="right" disabled={week >= WEEKS - 1} onPress={() => pick(week + 1)} />
      </View>
      {week !== home ? (
        <Pressable onPress={() => pick(home)} hitSlop={12} accessibilityRole="button" style={{ alignSelf: 'center', marginBottom: space.xs }}>
          <Text style={{ ...type.caps, color: orange.bottom }}>{home ? 'Back to next week' : 'Back to this week'}</Text>
        </Pressable>
      ) : null}

      {/* swipe left/right between weeks; opens on this week, or next week at the weekend */}
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: (home + PAST_WEEKS) * width, y: 0 }}
        onMomentumScrollEnd={(e) => setWeek(Math.round(e.nativeEvent.contentOffset.x / width) - PAST_WEEKS)}
      >
        {weeks.map((i) => {
          const { own, days } = weekDaysOf(i);
          return (
            <View key={i} style={{ width }}>
              {lessons === null ? null : own.length ? (
                <WeekGrid lessons={own} days={days} now={now} width={width - space.l * 2} periods={periods} />
              ) : (
                <View style={{ paddingHorizontal: space.l, paddingTop: space.xl, gap: space.s }}>
                  <Text style={type.body}>No lessons this week.</Text>
                  <Text style={type.small}>Holidays, or not synced yet. Pull down to sync, or check the login in</Text>
                  <Link href="/webuntis" style={{ ...type.small, color: orange.bottom }}>
                    WebUntis settings
                  </Link>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <Legend />
    </ScrollView>
  );
}

function WeekArrow({ dir, disabled, onPress }: { dir: 'left' | 'right'; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={dir === 'left' ? 'Previous week' : 'Next week'}
      accessibilityState={{ disabled }}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.5 : 1 })}
    >
      <SymbolView name={dir === 'left' ? 'chevron.left' : 'chevron.right'} size={17} weight="semibold" tintColor={paper.ink} />
    </Pressable>
  );
}

type Period = { start: number; end: number }; // minutes into the day

function WeekGrid({ lessons, days, now, width, periods }: { lessons: Lesson[]; days: Date[]; now: Date; width: number; periods: Period[] }) {
  const mins = (s: string) => {
    const d = new Date(s);
    return d.getHours() * 60 + d.getMinutes();
  };
  const top = Math.min(...lessons.map((l) => mins(l.start)));
  const bottom = Math.max(...lessons.map((l) => mins(l.end)));
  const colW = (width - TIME_COL) / days.length;
  // every school period in the day's span, like Untis; before the first sync that saves the timegrid, the lessons' own times
  const fallback = [...new Map(lessons.map((l) => [mins(l.start), { start: mins(l.start), end: mins(l.end) }])).values()];
  const rows = (periods.length ? periods : fallback).filter((p) => p.end > top && p.start < bottom);
  const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const timeText = { ...type.caps, letterSpacing: 0, fontVariant: ['tabular-nums' as const], position: 'absolute' as const, left: 4, lineHeight: 13 };

  return (
    <Glass style={{ marginHorizontal: space.l, marginTop: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden', paddingBottom: space.s }}>
      <View style={{ flexDirection: 'row', paddingLeft: TIME_COL, paddingVertical: space.s, borderBottomWidth: 1, borderBottomColor: paper.hair }}>
        {days.map((d) => {
          const today = sameDay(d, now);
          return (
            <View key={d.toISOString()} style={{ width: colW, alignItems: 'center' }} accessibilityLabel={d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}>
              <Text style={{ ...type.caps, color: today ? orange.bottom : paper.mute }}>{d.toLocaleDateString([], { weekday: 'short' })}</Text>
              <Text style={{ ...type.time, fontSize: 15, color: today ? orange.bottom : paper.ink }}>{d.getDate()}</Text>
            </View>
          );
        })}
      </View>
      <View style={{ height: (bottom - top) * PX_PER_MIN + space.s, marginTop: space.s }}>
        {rows.map((p) => (
          <View key={p.start} accessible accessibilityLabel={`${clock(p.start)} to ${clock(p.end)}`}>
            <Text style={{ ...timeText, fontFamily: font.capsBold, color: paper.ink, top: (p.start - top) * PX_PER_MIN }}>{clock(p.start)}</Text>
            <Text style={{ ...timeText, top: (p.end - top) * PX_PER_MIN - 16 }}>{clock(p.end)}</Text>
          </View>
        ))}
        {days.map((d, di) => {
          const dayLessons = lessons.filter((l) => sameDay(new Date(l.start), d));
          // lessons in the same slot (a cancelled one and its replacement, parallel groups) sit side by side
          const lane = new Map<number, number>();
          const laneEnds: string[] = [];
          for (const l of dayLessons) {
            const i = laneEnds.findIndex((end) => end <= l.start);
            const at = i < 0 ? laneEnds.length : i;
            laneEnds[at] = l.end;
            lane.set(l.id, at);
          }
          const w = colW / Math.max(1, laneEnds.length);
          return dayLessons.map((l) => (
            <LessonCell
              key={l.id}
              lesson={l}
              now={now}
              style={{ position: 'absolute', top: (mins(l.start) - top) * PX_PER_MIN, height: (mins(l.end) - mins(l.start)) * PX_PER_MIN - 3, left: TIME_COL + di * colW + lane.get(l.id)! * w, width: w - 3 }}
            />
          ));
        })}
      </View>
    </Glass>
  );
}

function Legend() {
  const swatch = (kind: LessonKind) => (
    <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: lessonColors[kind].face, borderWidth: 1.5, borderColor: lessonColors[kind].edge, borderStyle: kind === 'off' ? 'dashed' : 'solid' }} />
  );
  const items: [React.ReactNode, string][] = [
    [swatch('exam'), 'Exam'],
    [swatch('change'), 'Changed (room, sub)'],
    [swatch('home'), 'Work at home'],
    [swatch('off'), 'Cancelled'],
    [
      <View key="hw" style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: lessonColors.homework, alignItems: 'center', justifyContent: 'center' }}>
        <SymbolView name="book.closed.fill" size={9} tintColor="#FFFFFF" />
      </View>,
      'Homework due',
    ],
  ];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, rowGap: space.s, paddingHorizontal: space.l, paddingTop: space.l }}>
      {items.map(([mark, text]) => (
        <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {mark}
          <Text style={type.small}>{text}</Text>
        </View>
      ))}
      <Text style={type.small}>+1: more in that slot, tap to see.</Text>
    </View>
  );
}
