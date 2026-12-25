import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { deleteEventById } from '@/calendar';
import { JARVIS_ROOM } from '@/components/jarvis-key';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { previousText, setLabel } from '@/components/set-row';
import { SwipeRow } from '@/components/swipe-row';
import { WorkoutStats } from '@/components/workout-stats';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { MuscleMap } from '@/components/muscle-map';
import { ChartScrollView } from '@/components/chart-touch';
import { LineChart } from '@/components/line-chart';
import { deleteSet, deleteWorkout, exerciseHistory, getWorkout, loadFromCounts, parseList, workoutStats, type Session, type WExercise, type Workout } from '@/gym';
import { fmtKg, sessionSummary } from '@/lib/lifting';
import { fmtDay, fmtShortDay, fmtTime } from '@/lib/dates';
import { colors, font, paper, radius, space, type } from '@/lib/theme';

/** A past workout: totals and every set. Swipe a set to delete it; delete the whole workout at the bottom. */
export default function WorkoutDetail() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<{ workout: Workout; exercises: WExercise[] } | null>(null);
  const [past, setPast] = useState<Record<string, Session[]>>({}); // per exercise: sessions up to this workout, oldest first

  const reload = useCallback(() => {
    getWorkout(db, Number(id)).then(async (d) => {
      if (!d) return router.back();
      setData(d);
      const ids = [...new Set(d.exercises.map((e) => e.exercise.id))];
      const all = await Promise.all(ids.map((x) => exerciseHistory(db, x)));
      setPast(
        Object.fromEntries(
          ids.map((x, i) => [
            x,
            all[i]
              .filter((s) => s.start <= d.workout.start)
              .slice(0, 8)
              .reverse(),
          ]),
        ),
      );
    });
  }, [db, id]);
  useFocusEffect(reload);

  if (!data) return <View style={{ flex: 1, backgroundColor: paper.body }} />;
  const { workout, exercises } = data;
  const stats = workoutStats(exercises, workout.start, workout.end ?? workout.start, false);

  const removeWorkout = () =>
    Alert.alert('Delete workout?', `“${workout.name}” and all its sets. Its calendar entry goes too. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (workout.calendar_event_id) await deleteEventById(db, workout.calendar_event_id);
          await deleteWorkout(db, workout.id);
          router.back();
        },
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ChartScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: JARVIS_ROOM }}>
        <PaperTitle title={workout.name} left={fmtDay(new Date(workout.start))} rightMeta={`${fmtTime(new Date(workout.start))}–${workout.end ? fmtTime(new Date(workout.end)) : ''}`} />
        <View style={{ height: space.l }} />
        <WorkoutStats durationSec={stats.durationSec} volume={stats.volume} sets={stats.sets} exercises={stats.exercises} />

        <SectionHead title="Muscles" meta="darker = more sets" />
        <MuscleMap load={loadFromCounts(exercises.map((e) => ({ ...e.exercise, working: e.sets.filter((s) => s.type !== 'warmup').length })))} scale={0.6} />

        {exercises.map((e) => (
          <View key={e.id}>
            <SectionHead title={e.exercise.name} meta={`${e.sets.length} sets`} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginHorizontal: space.l, marginBottom: space.s }}>
              <ExerciseThumb id={e.exercise.id} images={e.exercise.images} name={e.exercise.name} size={56} />
              <Text style={{ ...type.small, flex: 1 }}>{parseList(e.exercise.primary_muscles).join(', ')}</Text>
            </View>
            <Compare sessions={past[e.exercise.id] ?? []} workoutId={workout.id} weighted={e.exercise.kind === 'weight_reps' || e.exercise.kind === 'weighted_bw'} />
            {e.sets.map((s, i) => (
              <View key={s.id} style={{ marginHorizontal: space.l, marginBottom: 4 }}>
                <SwipeRow
                  onSwipeLeft={() =>
                    Alert.alert('Delete set?', undefined, [
                      { text: 'Cancel', style: 'cancel', onPress: reload },
                      { text: 'Delete', style: 'destructive', onPress: () => deleteSet(db, s.id).then(reload) },
                    ])
                  }
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 40, paddingHorizontal: space.s, borderRadius: radius.s, backgroundColor: paper.body }}>
                    <Text style={{ fontFamily: font.capsBold, fontSize: 15, width: 24, textAlign: 'center', color: paper.ink }}>{setLabel(e.sets, i)}</Text>
                    <Text style={{ ...type.body, flex: 1, fontVariant: ['tabular-nums'] }}>{previousText(e.exercise.kind, s)}</Text>
                  </View>
                </SwipeRow>
              </View>
            ))}
          </View>
        ))}

        <Pressable onPress={removeWorkout} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: space.xl }}>
          <Text style={{ ...type.caps, color: colors.danger }}>Delete workout</Text>
        </Pressable>
      </ChartScrollView>
    </>
  );
}

const delta = (now: number, before: number, unit: string) => `${now >= before ? '+' : '−'}${fmtKg(Math.abs(now - before))} ${unit}`;

/** This session against the previous one of the same exercise, plus volume over the last sessions up to this one. */
function Compare({ sessions, workoutId, weighted }: { sessions: Session[]; workoutId: number; weighted: boolean }) {
  const i = sessions.findIndex((s) => s.workout_id === workoutId);
  if (!weighted || i < 1) return null;
  const now = sessionSummary(sessions[i].sets);
  const before = sessionSummary(sessions[i - 1].sets);
  return (
    <View style={{ marginBottom: space.s, gap: space.s }}>
      <Text style={{ ...type.small, marginHorizontal: space.l }}>
        vs {fmtShortDay(new Date(sessions[i - 1].start))}: 1RM {delta(now.e1rm, before.e1rm, 'kg')} · top set {delta(now.top, before.top, 'kg')} · volume {delta(now.volume, before.volume, 'kg')}
      </Text>
      <LineChart values={sessions.map((s) => sessionSummary(s.sets).volume)} labels={sessions.map((s) => `${new Date(s.start).getDate()}.${new Date(s.start).getMonth() + 1}`)} unit="kg" height={56} per="sessions" />
    </View>
  );
}
