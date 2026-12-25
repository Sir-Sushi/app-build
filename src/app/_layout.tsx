import { InterTight_500Medium, InterTight_600SemiBold, InterTight_700Bold, useFonts } from '@expo-google-fonts/inter-tight';
import { SpaceGrotesk_500Medium, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { Stack } from 'expo-router/stack';
import { DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Appearance } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ensurePlannerCalendar, requestCalendarAccess } from '@/calendar';
import { prepareBriefing } from '@/assistant/briefing';
import { migrate } from '@/db';
import { font, paper } from '@/lib/theme';
import { requestNotificationAccess } from '@/notifications';
import { JarvisBriefings } from '@/components/jarvis-briefings';
import { JarvisWake } from '@/components/jarvis-wake';
import { withJarvisKey } from '@/components/jarvis-screen-key';
import { UndoToast } from '@/components/undo-toast';
import { syncGmail } from '@/gmail';
import { watchMeals } from '@/meal-watch';
import { runScheduler } from '@/scheduler';
import { listenWorkoutActivityTaps } from '@/workout-activity';
import { syncUntis } from '@/webuntis';
import { watchWidgets } from '@/widgets';

// The device body is always warm paper (light): native pickers, sheets and keyboards follow it.
Appearance.setColorScheme('light');

const DB_OPTIONS = { enableChangeListener: true }; // the widgets follow every change (src/widgets.ts)

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: paper.body, card: paper.body, text: paper.ink, border: paper.hair, primary: paper.ink },
};

const modalHeader = {
  headerStyle: { backgroundColor: paper.body },
  headerShadowVisible: false,
  headerTitleStyle: { fontFamily: font.title, fontSize: 17, color: paper.ink },
  contentStyle: { backgroundColor: paper.body },
};

/** WebUntis + Gmail refresh-on-open: on launch and every time the app is opened again (back from the background), then the
 * scheduler plans the week with what came in. A sync still running is joined, not doubled (all three are single-flight). */
function UntisAutoSync() {
  const db = useSQLiteContext();
  useEffect(() => listenWorkoutActivityTaps(db), [db]); // lock screen workout keys, on any screen
  useEffect(() => watchWidgets(db), [db]); // home and lock screen widgets
  useEffect(() => watchMeals(db), [db]); // the rest of the day's meals follow what was eaten
  useEffect(() => {
    const run = () => {
      Promise.allSettled([
        syncUntis(db), // the outcome is saved and shown on the WebUntis screen
        syncGmail(db), // only mail new since last time; outcome shown on Today and the Gmail screen
      ])
        .then(() => runScheduler(db))
        .then(() => prepareBriefing(db)); // last, so it knows today's changes
    };
    run();
    let prev = AppState.currentState;
    // background → active is an open; inactive → active (Control Center, a call banner) is not
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && prev === 'background') run();
      prev = s;
    });
    return () => sub.remove();
  }, [db]);
  return null;
}

/** A link straight to Jarvis (aioplanner://jarvis, a notification) opens it over the tabs, also from a closed app. */
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ InterTight_500Medium, InterTight_600SemiBold, InterTight_700Bold, SpaceGrotesk_500Medium, SpaceGrotesk_700Bold, Doto_900Black: require('../../assets/fonts/doto-black-aio.ttf') }); // Doto with a boxier 0 (scripts/patch_doto.py)
  const [permsAsked, setPermsAsked] = useState(false);

  // Ask for calendar + notification access once, before any screen reads the calendar.
  useEffect(() => {
    Promise.allSettled([
      requestCalendarAccess().then(async (ok) => {
        if (ok) await ensurePlannerCalendar();
      }),
      requestNotificationAccess(),
    ]).finally(() => setPermsAsked(true));
  }, []);

  if (!fontsLoaded || !permsAsked) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: paper.body }}>
      <ThemeProvider value={theme}>
        <SQLiteProvider databaseName="planner.db" onInit={migrate} options={DB_OPTIONS}>
          <StatusBar style="dark" />
          <Stack screenOptions={{ contentStyle: { backgroundColor: paper.body } }} screenLayout={withJarvisKey}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="task" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="workout" options={{ presentation: 'fullScreenModal', headerShown: false, gestureEnabled: false }} />
            <Stack.Screen name="workout-start" options={{ headerShown: false, animation: 'none' }} />
            <Stack.Screen name="workout-finish" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="history/[id]" options={{ title: '', ...modalHeader, headerBackButtonDisplayMode: 'minimal' }} />
            <Stack.Screen name="body" options={{ title: '', ...modalHeader, headerBackButtonDisplayMode: 'minimal' }} />
            <Stack.Screen name="stats" options={{ title: '', ...modalHeader, headerBackButtonDisplayMode: 'minimal' }} />
            <Stack.Screen name="food-stats" options={{ title: '', ...modalHeader, headerBackButtonDisplayMode: 'minimal' }} />
            <Stack.Screen name="routine" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="gym-session" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="exercises" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="exercise/[id]" options={{ title: '', ...modalHeader, headerBackButtonDisplayMode: 'minimal' }} />
            <Stack.Screen name="food-goal" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="supplement" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="food-add" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="food-portion" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="food-edit" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="food-confirm" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="food-meal" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="food-scan" options={{ presentation: 'fullScreenModal', headerShown: false }} />
            <Stack.Screen name="food-photo" options={{ presentation: 'fullScreenModal', headerShown: false }} />
            <Stack.Screen name="recipe" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="calendars" options={{ presentation: 'modal', title: 'Calendars', ...modalHeader }} />
            <Stack.Screen name="webuntis" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen name="gmail" options={{ presentation: 'modal', ...modalHeader }} />
            <Stack.Screen
              name="jarvis"
              options={{ presentation: 'formSheet', headerShown: false, sheetAllowedDetents: [0.62, 1], sheetCornerRadius: 36, contentStyle: { backgroundColor: paper.displayFace } }}
            />
            <Stack.Screen name="jarvis-settings" options={{ presentation: 'modal', title: 'Jarvis', ...modalHeader }} />
            <Stack.Screen name="jarvis-history" options={{ presentation: 'modal', title: 'Conversation', ...modalHeader }} />
            <Stack.Screen name="school-week" options={{ title: '', ...modalHeader, headerBackButtonDisplayMode: 'minimal' }} />
          </Stack>
          <UndoToast />
          <UntisAutoSync />
          <JarvisBriefings />
          <JarvisWake />
        </SQLiteProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
