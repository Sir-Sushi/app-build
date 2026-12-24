import { useFocusEffect, usePathname } from 'expo-router';
import { useCallback } from 'react';
import type { Here } from '@/assistant/context';
import { JarvisKey } from '@/components/jarvis-key';
import { space } from '@/lib/theme';
import { useUndo } from '@/lib/undo';

type Params = Record<string, string | undefined>;

/**
 * Which stack screens carry Jarvis' key, and what each one tells it. A screen that isn't here has none, on purpose: the cameras, forms
 * with unsaved input (an answer could change what is being edited), pickers and sign-ins. The tabs and the live workout place their own.
 */
const SCREENS: Record<string, (p: Params) => Here | null> = {
  task: (p) => (p.id ? { screen: 'a task', taskId: Number(p.id) } : null), // a new task is a form
  'food-meal': (p) => ({ screen: 'a meal', date: p.date, meal: p.meal }),
  'food-stats': () => ({ screen: 'nutrition statistics' }),
  'exercise/[id]': (p) => ({ screen: 'an exercise', exerciseId: p.id }),
  'history/[id]': (p) => ({ screen: 'a finished workout', workoutId: Number(p.id) }),
  stats: () => ({ screen: 'training statistics' }),
  body: () => ({ screen: 'body measurements' }),
  'school-week': () => ({ screen: 'the school week' }),
};

/** The root stack's screenLayout: puts the key inside each screen, because iOS draws a modal above anything outside it. */
export function withJarvisKey({ route, children }: { route: { name: string; params?: object }; children: React.ReactElement }) {
  const here = Object.hasOwn(SCREENS, route.name) ? SCREENS[route.name]((route.params ?? {}) as Params) : null;
  if (!here) return children;
  return (
    <>
      {children}
      <JarvisKey here={here} />
    </>
  );
}

// the day (and meal) a tab is showing, so "what's on that day" means the day in view
const inView: Partial<Record<'calendar' | 'food', Omit<Here, 'screen'>>> = {};
export function useTabHere(tab: 'calendar' | 'food', { date, meal }: Omit<Here, 'screen'>) {
  useFocusEffect(
    useCallback(() => {
      inView[tab] = { date, meal };
    }, [tab, date, meal]),
  );
}

const TAB_BAR = 64; // the floating tab bar above the safe area
const DOCK = 60; // the running workout docked above it
const TOAST = 60; // the Undo toast

/** The key on the five tabs: above the tab bar, and above the docked workout and the Undo toast while they show. */
export function TabsJarvisKey({ docked }: { docked: boolean }) {
  const path = usePathname();
  const { toast } = useUndo();
  const tab = path.split('/')[1] || 'today';
  const here = { screen: `the ${tab} tab`, ...(tab === 'calendar' || tab === 'food' ? inView[tab] : null) };
  return <JarvisKey here={here} bottom={TAB_BAR + space.m + (docked ? DOCK : 0) + (toast ? TOAST : 0)} />;
}
