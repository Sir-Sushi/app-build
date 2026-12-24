import { useFocusEffect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { TabsJarvisKey } from '@/components/jarvis-screen-key';
import { WorkoutDock, type DockedWorkout } from '@/components/workout-dock';
import { activeWorkout, discardWorkout, getWorkout } from '@/gym';
import { nextSet } from '@/lib/next-set';
import { paper } from '@/lib/theme';
import { endWorkoutActivity } from '@/workout-activity';

export default function TabLayout() {
  const db = useSQLiteContext();
  // the running workout, if any, docked above the tab bar; re-read whenever the tabs come back (the workout screen is a modal on top)
  const [docked, setDocked] = useState<(DockedWorkout & { id: number }) | null>(null);
  const load = useCallback(async () => {
    const w = await activeWorkout(db);
    if (!w) return setDocked(null);
    const d = await getWorkout(db, w.id);
    const on = (d && nextSet(d.exercises)?.we) ?? d?.exercises.at(-1); // the exercise you're on
    setDocked({ id: w.id, start: w.start, exercise: on?.exercise.name ?? null });
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => sub.remove();
  }, [load]);

  const discard = () =>
    Alert.alert('Discard workout?', 'Everything logged in this workout is deleted.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          if (docked) await discardWorkout(db, docked.id);
          await endWorkoutActivity();
          load();
        },
      },
    ]);

  return (
    <>
      <NativeTabs tintColor={paper.ink} iconColor={paper.mute}>
        {docked ? (
          <NativeTabs.BottomAccessory>
            <WorkoutDock workout={docked} onDiscard={discard} />
          </NativeTabs.BottomAccessory>
        ) : null}
        <NativeTabs.Trigger name="gym">
          <NativeTabs.Trigger.Icon sf="dumbbell" md="fitness_center" />
          <NativeTabs.Trigger.Label>Gym</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="food">
          <NativeTabs.Trigger.Icon sf={{ default: 'fork.knife.circle', selected: 'fork.knife.circle.fill' }} md="restaurant" />
          <NativeTabs.Trigger.Label>Food</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(today)">
          <NativeTabs.Trigger.Icon sf={{ default: 'sun.max', selected: 'sun.max.fill' }} md="today" />
          <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="calendar">
          <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
          <NativeTabs.Trigger.Label>Calendar</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="tasks">
          <NativeTabs.Trigger.Icon sf={{ default: 'checklist', selected: 'checklist.checked' }} md="checklist" />
          <NativeTabs.Trigger.Label>Tasks</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      <TabsJarvisKey docked={!!docked} />
    </>
  );
}
