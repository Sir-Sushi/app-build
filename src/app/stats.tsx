import { useFocusEffect } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Pressable, Text, View } from 'react-native';
import { JARVIS_ROOM } from '@/components/jarvis-key';
import { MuscleBars, MuscleMap } from '@/components/muscle-map';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { muscleLoadBetween, recentWorkouts, workoutDaysBetween, workoutStarts } from '@/gym';
import { addDays, fmtMonth, monthGrid, sameDay, startOfDay, ymd } from '@/lib/dates';
import { fmtKg, weekStreak, weeklyTotals } from '@/lib/lifting';
import { ChartScrollView } from '@/components/chart-touch';
import { LineChart } from '@/components/line-chart';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '3 months' },
];

/** Which muscles you trained (heatmap: darker = more sets), sets per muscle, and the totals for a period. */
export default function Stats() {
  const db = useSQLiteContext();
  const [days, setDays] = useState(7);
  const [load, setLoad] = useState<Record<string, number>>({});
  const [trainedDays, setTrainedDays] = useState<Set<string>>(new Set());
  const [totals, setTotals] = useState({ workouts: 0, sets: 0, volume: 0, minutes: 0 });
  const [allDays, setAllDays] = useState<Date[]>([]);
  const [month, setMonth] = useState(() => new Date());
  const [weekly, setWeekly] = useState<ReturnType<typeof weeklyTotals>>([]);
  useFocusEffect(
    useCallback(() => {
      workoutStarts(db).then((w) => setAllDays(w.map((x) => new Date(x.start))));
    }, [db]),
  );

  const to = addDays(startOfDay(new Date()), 1);
  const from = addDays(to, -days);
  useFocusEffect(
    useCallback(() => {
      Promise.all([muscleLoadBetween(db, from, to), workoutDaysBetween(db, from, to), recentWorkouts(db, 1000)]).then(([l, d, ws]) => {
        setLoad(l);
        setWeekly(weeklyTotals(ws, 12));
        setTrainedDays(new Set(d.map((x) => ymd(new Date(x.start)))));
        const inRange = ws.filter((w) => new Date(w.start) >= from && new Date(w.start) < to);
        setTotals({
          workouts: inRange.length,
          sets: inRange.reduce((n, w) => n + w.sets, 0),
          volume: inRange.reduce((n, w) => n + w.volume, 0),
          minutes: inRange.reduce((n, w) => n + (new Date(w.end!).getTime() - new Date(w.start).getTime()) / 60000, 0),
        });
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, days]),
  );

  const week = Array.from({ length: 7 }, (_, i) => addDays(to, i - 7));
  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ChartScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: JARVIS_ROOM }}>
        <PaperTitle title="Statistics" left="Muscles trained, darker = more sets" />

        <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l, paddingTop: space.l }}>
          {RANGES.map((r) => (
            <Pressable
              key={r.days}
              onPress={() => setDays(r.days)}
              hitSlop={{ top: 2, bottom: 2 }}
              accessibilityRole="radio"
              accessibilityState={{ selected: days === r.days }}
              style={{ ...(days === r.days ? keys.black : keys.light), flex: 1, height: 40, borderRadius: radius.s + 2, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: font.title, fontSize: 14, color: days === r.days ? keyText.black.title : paper.ink }}>{r.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* last 7 days: which days had a workout */}
        <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: space.l, paddingTop: space.l }}>
          {week.map((d) => {
            const on = trainedDays.has(ymd(d));
            const today = sameDay(d, new Date());
            return (
              <View
                key={ymd(d)}
                accessible
                accessibilityLabel={`${d.toLocaleDateString([], { weekday: 'long' })}${on ? ', workout' : ''}`}
                style={{ ...(on ? keys.orange : keys.light), flex: 1, height: 58, borderRadius: radius.s + 2, alignItems: 'center', justifyContent: 'center', gap: 2 }}
              >
                <Text style={{ ...type.caps, color: on ? keyText.orange.sub : paper.mute }}>{d.toLocaleDateString('en-GB', { weekday: 'narrow' })}</Text>
                <Text style={{ fontFamily: font.capsBold, fontSize: 16, color: on ? keyText.orange.title : today ? orange.bottom : paper.ink }}>{d.getDate()}</Text>
              </View>
            );
          })}
        </View>

        <View style={{ paddingTop: space.xl }}>
          <MuscleMap load={load} scale={0.8} legend />
        </View>

        <SectionHead
          title="Calendar"
          right={
            <View style={{ flexDirection: 'row', gap: space.m }}>
              <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Previous month">
                <SymbolView name="chevron.left" size={13} weight="semibold" tintColor={paper.ink} />
              </Pressable>
              <Text style={{ ...type.caps, color: paper.ink }}>{fmtMonth(month)}</Text>
              <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Next month">
                <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={paper.ink} />
              </Pressable>
            </View>
          }
        />
        <Text style={{ ...type.body, paddingHorizontal: space.l, paddingBottom: space.s }}>
          <Text style={{ fontFamily: font.capsBold, color: orange.bottom }}>{weekStreak(allDays)}</Text> week{weekStreak(allDays) === 1 ? '' : 's'} in a row with a workout
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space.l }}>
          {monthGrid(month).map((d) => {
            const trained = allDays.some((w) => sameDay(w, d));
            if (d.getMonth() !== month.getMonth()) return <View key={ymd(d)} style={{ width: `${100 / 7}%`, aspectRatio: 1 }} />;
            return (
              <View key={ymd(d)} accessible accessibilityLabel={`${d.toLocaleDateString([], { day: 'numeric', month: 'long' })}${trained ? ', workout' : ''}`} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 3 }}>
                <View style={{ ...(trained ? keys.orange : {}), flex: 1, borderRadius: radius.s, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.capsBold, fontSize: 14, color: trained ? keyText.orange.title : sameDay(d, new Date()) ? orange.bottom : paper.ink }}>{d.getDate()}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <SectionHead title="Totals" meta={RANGES.find((r) => r.days === days)!.label} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.l }}>
          {[
            { label: 'Workouts', value: `${totals.workouts}` },
            { label: 'Time', value: `${Math.floor(totals.minutes / 60)}h ${Math.round(totals.minutes % 60)}min` },
            { label: 'Sets', value: `${totals.sets}` },
            { label: 'Volume', value: `${fmtKg(totals.volume)} kg` },
          ].map((c) => (
            <View key={c.label} style={{ ...keys.light, width: '48%', flexGrow: 1, borderRadius: radius.m, padding: space.m, gap: 2 }}>
              <Text style={type.caps}>{c.label}</Text>
              <Text style={{ fontFamily: font.capsBold, fontSize: 22, color: paper.ink }}>{c.value}</Text>
            </View>
          ))}
        </View>

        <SectionHead title="Sets per muscle" meta="primary 1, secondary ½" />
        <MuscleBars load={load} />

        {[
          { title: 'Volume per week', unit: 'kg', values: weekly.map((w) => Math.round(w.volume)) },
          { title: 'Workouts per week', unit: 'workouts', values: weekly.map((w) => w.workouts) },
          { title: 'Sets per week', unit: 'sets', values: weekly.map((w) => w.sets) },
          { title: 'Time per week', unit: 'min', values: weekly.map((w) => Math.round(w.minutes)) },
        ].map((c) => (
          <View key={c.title}>
            <SectionHead title={c.title} meta={`last 12 weeks · avg ${fmtKg(c.values.reduce((a, b) => a + b, 0) / Math.max(1, c.values.length))} ${c.unit}`} />
            <LineChart values={c.values} labels={weekly.map((w) => `${w.week.getDate()}.${w.week.getMonth() + 1}`)} unit={c.unit} height={100} per="weeks" />
          </View>
        ))}
      </ChartScrollView>
    </>
  );
}
