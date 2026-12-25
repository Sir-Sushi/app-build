import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { activeWorkout, getRoutine, startWorkout } from '@/gym';
import { paper } from '@/lib/theme';

/** The widget's Workout key: starts the planned routine (or resumes the workout that's already running) and becomes its screen. */
export default function WorkoutStart() {
  const db = useSQLiteContext();
  const id = Number(useLocalSearchParams<{ routine?: string }>().routine);
  const started = useRef(false); // once, also when React runs the effect twice
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      if (!(await activeWorkout(db))) {
        if (!id || !(await getRoutine(db, id))) return router.dismissTo('/gym'); // deleted since the widget was drawn
        await startWorkout(db, id);
      }
      router.replace('/workout');
    })();
  }, [db, id]);
  return <View style={{ flex: 1, backgroundColor: paper.body }} />;
}
