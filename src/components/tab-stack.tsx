import { Stack } from 'expo-router/stack';
import { paper } from '@/lib/theme';

/** Stack inside every tab. Tab roots draw their own title, so no native header there. */
export function TabStack() {
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: paper.body } }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  );
}
