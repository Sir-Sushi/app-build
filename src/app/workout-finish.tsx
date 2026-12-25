import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { addWorkoutEvent } from '@/calendar';
import { HeaderButton } from '@/components/header-button';
import { SectionHead } from '@/components/section-head';
import { previousText } from '@/components/set-row';
import { WorkoutStats } from '@/components/workout-stats';
import { MuscleMap } from '@/components/muscle-map';
import { activeWorkout, finishWorkout, getWorkout, isFilled, loadFromCounts, workoutStats, type WExercise, type Workout } from '@/gym';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';
import { endWorkoutActivity } from '@/workout-activity';

/** Confirm screen before ending a workout: totals, what's counted, and what to do with unticked sets. */
export default function FinishWorkout() {
  const db = useSQLiteContext();
  const [data, setData] = useState<{ workout: Workout; exercises: WExercise[] } | null>(null);
  const [countUnticked, setCountUnticked] = useState(true);
  const [end] = useState(() => new Date());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    activeWorkout(db).then((w) => (w ? getWorkout(db, w.id).then(setData) : router.back()));
  }, [db]);

  if (!data) return <View style={{ flex: 1, backgroundColor: paper.body }} />;
  const unticked = data.exercises.flatMap((e) => e.sets.filter((s) => !s.done && isFilled(s))).length;
  const counts = (s: WExercise['sets'][number]) => !!s.done || (countUnticked && isFilled(s));
  const stats = workoutStats(data.exercises, data.workout.start, end, countUnticked);
  const kept = data.exercises.filter((e) => e.sets.some(counts));

  const save = async () => {
    setSaving(true);
    // stop a pending "Rest over" notification
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(pending.filter((n) => n.content.title === 'Rest over').map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    const notes = kept
      .map(
        (e) =>
          `${e.exercise.name}: ${e.sets
            .filter(counts)
            .map((s) => previousText(e.exercise.kind, s))
            .join(', ')}`,
      )
      .join('\n');
    const eventId = kept.length ? await addWorkoutEvent(db, data.workout.name, new Date(data.workout.start), end, notes) : null;
    await finishWorkout(db, data.workout.id, eventId, countUnticked);
    await endWorkoutActivity();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.dismissAll(); // closes this sheet and the workout
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Finish workout',
          headerLeft: () => <HeaderButton label="Back" onPress={() => router.back()} />,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingTop: space.l, paddingBottom: 60 }}>
        <WorkoutStats durationSec={stats.durationSec} volume={stats.volume} sets={stats.sets} exercises={stats.exercises} />

        {unticked ? (
          <>
            <SectionHead title="Unticked sets" meta={`${unticked} filled in`} />
            <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l }}>
              {[
                { on: true, label: `Count them (${unticked})` },
                { on: false, label: 'Drop them' },
              ].map((o) => (
                <Pressable
                  key={o.label}
                  onPress={() => setCountUnticked(o.on)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: countUnticked === o.on }}
                  style={{ ...(countUnticked === o.on ? keys.black : keys.light), flex: 1, minHeight: 48, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ fontFamily: font.title, fontSize: 15, color: countUnticked === o.on ? keyText.black.title : paper.ink }}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        <SectionHead title="Muscles" meta="darker = more sets" />
        <MuscleMap load={loadFromCounts(kept.map((e) => ({ ...e.exercise, working: e.sets.filter((s) => counts(s) && s.type !== 'warmup').length })))} scale={0.6} />

        <SectionHead title="Summary" meta={`${kept.length} exercises`} />
        {kept.length ? (
          kept.map((e) => (
            <View key={e.id} style={{ paddingHorizontal: space.l, paddingVertical: space.s, borderBottomWidth: 1, borderBottomColor: paper.hair, gap: 2 }}>
              <Text style={type.item}>{e.exercise.name}</Text>
              <Text style={{ ...type.small, fontVariant: ['tabular-nums'] }}>
                {e.sets
                  .filter(counts)
                  .map((s) => `${s.type === 'warmup' ? 'W ' : ''}${previousText(e.exercise.kind, s)}`)
                  .join('   ')}
              </Text>
            </View>
          ))
        ) : (
          <Text style={{ ...type.small, paddingHorizontal: space.l }}>Nothing logged. Saving ends the workout without a calendar entry.</Text>
        )}

        <View style={{ paddingHorizontal: space.l, paddingTop: space.xl, gap: space.m }}>
          <Pressable
            onPress={save}
            disabled={saving}
            accessibilityRole="button"
            style={({ pressed }) => ({ ...keys.orange, minHeight: 56, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }], opacity: saving ? 0.7 : 1 })}
          >
            <Text style={{ fontFamily: font.title, fontSize: 17, color: keyText.orange.title }}>{saving ? 'Saving…' : 'Save workout'}</Text>
          </Pressable>
          <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: space.m }}>
            <Text style={{ ...type.caps, color: orange.bottom }}>Keep going</Text>
          </Pressable>
        </View>
      </ScrollView>
    </>
  );
}
