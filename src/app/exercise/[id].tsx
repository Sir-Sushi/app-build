import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { JARVIS_ROOM } from '@/components/jarvis-key';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { exerciseHistory, getExercise, IMAGE_BASE, parseList, type Exercise, type Session } from '@/gym';
import { fmtShortDay } from '@/lib/dates';
import { addSession, emptyRecords, fmtDuration, fmtKg, sessionSummary, setVolume } from '@/lib/lifting';
import { ChartScrollView } from '@/components/chart-touch';
import { LineChart } from '@/components/line-chart';
import { previousText } from '@/components/set-row';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

/** One exercise: records, progress chart, history, how-to. */
export default function ExerciseDetail() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [ex, setEx] = useState<Exercise | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);

  useEffect(() => {
    getExercise(db, id).then(setEx);
    exerciseHistory(db, id).then(setSessions);
  }, [db, id]);

  if (!ex) return <View style={{ flex: 1, backgroundColor: paper.body }} />;
  const rec = sessions.reduce((r, s) => addSession(r, s.sets), emptyRecords());
  const weighted = ex.kind === 'weight_reps' || ex.kind === 'weighted_bw';
  const cards = weighted
    ? [
        { label: 'Heaviest', value: `${fmtKg(rec.heaviest)} kg` },
        { label: 'Best 1RM (est.)', value: `${fmtKg(rec.best1rm)} kg` },
        { label: 'Best set', value: `${fmtKg(rec.bestSetVolume)} kg` },
        { label: 'Best session', value: `${fmtKg(rec.bestSessionVolume)} kg` },
      ]
    : ex.kind === 'duration'
      ? [{ label: 'Longest', value: fmtDuration(rec.longest) }]
      : ex.kind === 'distance_time'
        ? [{ label: 'Farthest', value: `${fmtKg(rec.farthest / 1000)} km` }]
        : [{ label: 'Most reps', value: `${rec.mostReps}` }];

  // Charts: oldest → newest, last 20 sessions.
  const recent = sessions.slice(0, 20).reverse();
  const labels = recent.map((s) => `${new Date(s.start).getDate()}.${new Date(s.start).getMonth() + 1}`);
  const metric = (s: Session) => {
    const sets = s.sets.filter((x) => x.type !== 'warmup');
    if (ex.kind === 'duration') return Math.max(0, ...sets.map((x) => x.duration_sec ?? 0));
    if (ex.kind === 'distance_time') return Math.max(0, ...sets.map((x) => (x.distance_m ?? 0) / 1000));
    return Math.max(0, ...sets.map((x) => x.reps ?? 0));
  };
  const summaries = recent.map((s) => sessionSummary(s.sets));
  const charts = weighted
    ? [
        { title: 'Estimated 1RM', unit: 'kg', values: summaries.map((x) => Math.round(x.e1rm * 10) / 10) },
        { title: 'Top set', unit: 'kg', values: summaries.map((x) => x.top) },
        { title: 'Volume per session', unit: 'kg', values: summaries.map((x) => x.volume) },
      ]
    : [{ title: 'Best set', unit: ex.kind === 'duration' ? 'sec' : ex.kind === 'distance_time' ? 'km' : 'reps', values: recent.map(metric) }];

  const images = parseList(ex.images);
  const steps = parseList(ex.steps);
  const muscles = [...parseList(ex.primary_muscles), ...parseList(ex.secondary_muscles)];

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ChartScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: JARVIS_ROOM }}>
        <PaperTitle title={ex.name} left={muscles.join(', ') || 'custom'} rightMeta={ex.equipment ?? undefined} />

        <SectionHead title="Records" meta={`${sessions.length} sessions`} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.l }}>
          {cards.map((c, i) => (
            <View key={c.label} style={{ ...keys[i === 1 || cards.length === 1 ? 'orange' : 'light'], width: '48%', flexGrow: 1, borderRadius: radius.m, padding: space.m, gap: 2 }}>
              <Text style={{ ...type.caps, color: keyText[i === 1 || cards.length === 1 ? 'orange' : 'light'].sub }}>{c.label}</Text>
              <Text style={{ fontFamily: font.capsBold, fontSize: 24, color: keyText[i === 1 || cards.length === 1 ? 'orange' : 'light'].title }}>{sessions.length ? c.value : '–'}</Text>
            </View>
          ))}
        </View>

        {recent.length > 1
          ? charts.map((c) => (
              <View key={c.title}>
                <SectionHead title={c.title} meta={`last ${fmtKg(c.values[c.values.length - 1])} ${c.unit} · best ${fmtKg(Math.max(...c.values))} ${c.unit}`} />
                <LineChart values={c.values} labels={labels} unit={c.unit} height={110} per="sessions" />
              </View>
            ))
          : null}

        <SectionHead title="History" meta={sessions.length ? '' : 'none yet'} />
        {sessions.slice(0, 30).map((s) => (
          <View key={s.workout_id} style={{ paddingHorizontal: space.l, paddingVertical: space.s, borderBottomWidth: 1, borderBottomColor: paper.hair, gap: 2 }}>
            <Text style={type.caps}>{fmtShortDay(new Date(s.start))}</Text>
            <Text style={{ ...type.body, fontVariant: ['tabular-nums'] }}>{s.sets.map((x) => `${x.type === 'warmup' ? 'W ' : ''}${previousText(ex.kind, x)}`).join('   ')}</Text>
            {weighted ? <Text style={type.small}>Volume {fmtKg(s.sets.filter((x) => x.type !== 'warmup').reduce((v, x) => v + setVolume(x), 0))} kg</Text> : null}
          </View>
        ))}

        {images.length || steps.length ? <SectionHead title="How to" /> : null}
        {images.length ? (
          <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l }}>
            {images.slice(0, 2).map((p) => (
              <Image key={p} source={{ uri: IMAGE_BASE + p }} accessibilityIgnoresInvertColors style={{ flex: 1, aspectRatio: 1, borderRadius: radius.m, backgroundColor: paper.panel }} />
            ))}
          </View>
        ) : null}
        {steps.map((t, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.m, paddingHorizontal: space.l, paddingTop: space.m }}>
            <Text style={{ ...type.time, color: orange.bottom, width: 18 }}>{i + 1}</Text>
            <Text style={{ ...type.body, flex: 1, lineHeight: 21 }}>{t}</Text>
          </View>
        ))}
      </ChartScrollView>
    </>
  );
}
