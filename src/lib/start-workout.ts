import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert } from 'react-native';
import { activeWorkout, startWorkout } from '@/gym';

/** Starts a workout (empty or from a routine) and opens it. If one is already running, offers to resume it instead. */
export async function beginWorkout(db: SQLiteDatabase, routineId?: number) {
  const running = await activeWorkout(db);
  if (running) {
    return Alert.alert('Workout in progress', `“${running.name}” is still running.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Resume it', onPress: () => router.push('/workout') },
    ]);
  }
  await startWorkout(db, routineId);
  router.push('/workout');
}
