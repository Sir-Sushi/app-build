import { Button, HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  aspectRatio,
  background,
  buttonBorderShape,
  buttonStyle,
  clipShape,
  controlSize,
  font,
  foregroundStyle,
  frame,
  labelStyle,
  labelsHidden,
  lineLimit,
  monospacedDigit,
  padding,
  resizable,
  shapes,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import type { LiveActivity, LiveActivityEnvironment, LiveActivityFactory } from 'expo-widgets';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import { activeWorkout, setRestUntil, shiftRest } from '@/gym';
import { cancelNotification, scheduleAt } from '@/notifications';

/** What the lock screen shows during a workout. Times are epoch ms (props travel as JSON). */
export type WorkoutActivityProps = {
  startedAt: number;
  exercise: string;
  line: string; // "Set 2 of 3", or while resting "Next: set 3 of 3 (50 kg × 8)"
  target: string; // the set the tick button logs, e.g. "55 kg × 8"
  restFrom: number | null;
  restUntil: number | null;
  restSec?: number; // in next.tick: the rest starts when the key is tapped
  thumb?: string | null; // the exercise's picture, a file in the shared App Group folder (src/lib/island-thumb.ts)
  sets?: string; // "1/3": the set to log, of this exercise's sets
  next?: Record<string, WorkoutActivityProps | { restShift: number }>; // each key's result, applied natively on tap (see scripts/ios/); restShift moves the running rest
};

// Runs in the widget extension's own runtime: only Expo UI views, nothing from outside this function.
// Hevy's controls in the app's "console" look: black display, warm off-white text, signal-orange keys.
// The lock screen allows ~160pt of height, so it is two rows: the exercise, then the set to log or the rest controls.
const WorkoutActivity = (props: WorkoutActivityProps, environment: LiveActivityEnvironment) => {
  'widget';
  const orange = '#EE5A24';
  const text = '#F2F0EA';
  const mute = '#C9C6BE'; // light enough to read on the see-through lock screen
  const key = '#2E2E2D'; // black key face
  const resting = props.restUntil != null && props.restFrom != null && !environment.isStale; // stale = the rest ran out while the app slept
  const elapsed = { lower: new Date(props.startedAt), upper: new Date(props.startedAt + 24 * 3600 * 1000) };
  const rest = resting ? { lower: new Date(props.restFrom!), upper: new Date(props.restUntil!) } : null;
  const keyStyle = (bg: string) => [buttonStyle('borderedProminent'), buttonBorderShape('roundedRectangle', 12), controlSize('large'), tint(bg)];
  const mono = (size: number, color: string) => [font({ size, weight: 'semibold', design: 'monospaced' }), monospacedDigit(), foregroundStyle(color)];
  // the exercise's picture in a white circle (as in the app), else the dumbbell on a black key
  const picture = (d: number) =>
    props.thumb ? (
      <Image uiImage={props.thumb} modifiers={[resizable(), aspectRatio({ contentMode: 'fill' }), frame({ width: d, height: d }), background('#FFFFFF', shapes.circle()), clipShape('circle')]} />
    ) : (
      <Image systemName="dumbbell.fill" size={d * 0.45} color={orange} modifiers={[frame({ width: d, height: d }), background(key, shapes.circle())]} />
    );
  return {
    banner: (
      <VStack alignment="leading" spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#161616'), widgetURL('aioplanner://workout')]}>
        <HStack spacing={12}>
          {picture(40)}
          <VStack alignment="leading" spacing={2}>
            <Text modifiers={[font({ size: 17, weight: 'semibold' }), foregroundStyle(text), lineLimit(1)]}>{props.exercise}</Text>
            <Text modifiers={[font({ size: 15, weight: 'medium' }), foregroundStyle(mute), lineLimit(1)]}>{props.line}</Text>
          </VStack>
          <Spacer />
          <Text timerInterval={elapsed} countsDown={false} modifiers={[...mono(16, text), frame({ width: 76, alignment: 'trailing' })]} />
        </HStack>
        {rest ? (
          <VStack spacing={10}>
            <HStack spacing={8}>
              <Button label="−15" target="rest-minus" modifiers={keyStyle(key)} />
              <Spacer />
              <Text timerInterval={rest} countsDown modifiers={[...mono(28, text), frame({ width: 92 })]} />
              <Spacer />
              <Button label="+15" target="rest-plus" modifiers={keyStyle(key)} />
              <Button label="Skip" target="rest-skip" modifiers={keyStyle(orange)} />
            </HStack>
            <ProgressView timerInterval={rest} countsDown modifiers={[labelsHidden(), tint(orange)]} />
          </VStack>
        ) : props.target ? (
          <HStack>
            <Text modifiers={[font({ size: 24, weight: 'semibold' }), foregroundStyle(text), lineLimit(1)]}>{props.target}</Text>
            <Spacer />
            <Button systemImage="checkmark" label="Done" target="tick" modifiers={[...keyStyle(orange), labelStyle('iconOnly')]} />
          </HStack>
        ) : null}
      </VStack>
    ),
    // compact island: the exercise's picture, then the set you're on ("1/3"), or the rest counting down in orange
    compactLeading: picture(26),
    compactTrailing: rest ? (
      <Text timerInterval={rest} countsDown modifiers={[...mono(15, orange), frame({ width: 48, alignment: 'trailing' })]} />
    ) : props.sets ? (
      <Text modifiers={[...mono(15, text), padding({ trailing: 2 })]}>{props.sets}</Text>
    ) : (
      <Text timerInterval={elapsed} countsDown={false} modifiers={[...mono(15, text), frame({ width: 56, alignment: 'trailing' })]} />
    ),
    minimal: picture(24),
    expandedLeading: <VStack modifiers={[padding({ leading: 6 })]}>{picture(36)}</VStack>,
    expandedTrailing: rest ? (
      <Text timerInterval={rest} countsDown modifiers={[...mono(15, orange), frame({ width: 60 })]} />
    ) : (
      <Text timerInterval={elapsed} countsDown={false} modifiers={[...mono(15, text), frame({ width: 60 })]} />
    ),
    expandedBottom: (
      <HStack modifiers={[padding({ horizontal: 6 })]}>
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 15, weight: 'semibold' }), lineLimit(1)]}>{props.exercise}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle(mute), lineLimit(1)]}>{rest ? props.line : props.target}</Text>
        </VStack>
        <Spacer />
        {rest ? (
          <Button label="Skip" target="rest-skip" modifiers={keyStyle(orange)} />
        ) : props.target ? (
          <Button systemImage="checkmark" label="Done" target="tick" modifiers={[...keyStyle(orange), labelStyle('iconOnly')]} />
        ) : null}
      </HStack>
    ),
  };
};

// The native module only exists in builds made after expo-widgets was added; older dev builds just skip the Live Activity.
let factory: LiveActivityFactory<WorkoutActivityProps> | null = null;
let widgets: typeof import('expo-widgets') | null = null;
if (Platform.OS === 'ios') {
  try {
    widgets = require('expo-widgets'); // eslint-disable-line @typescript-eslint/no-require-imports -- must not crash builds without the module
    factory = widgets!.createLiveActivity('WorkoutActivity', WorkoutActivity);
  } catch {
    factory = null;
  }
}

let current: LiveActivity<WorkoutActivityProps> | null = null;
let lastSent = '';
let pending: ReturnType<typeof setTimeout> | null = null;

/** Starts or updates the workout's Live Activity (once a rest is running it goes stale when the rest is over).
 * A tap's save re-renders a few times in a row: send only the last of a burst, and nothing that is already shown,
 * because iOS rations Live Activity updates from the background and a throttled card feels slow. */
export function showWorkoutActivity(props: WorkoutActivityProps) {
  if (!factory) return;
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = null;
    send(props);
  }, 250);
}

// the lock screen card only flips from the rest to the next set when iOS gets round to re-rendering it, so the end of a rest also buzzes
let alarm: { until: number | null; id: Promise<string | null> } = { until: null, id: Promise.resolve(null) };
function restAlarm(until: number | null, body: string) {
  if (alarm.until === until) return;
  const old = alarm.id;
  alarm = { until, id: old.then(cancelNotification).then(() => (until ? scheduleAt(new Date(until), 'Rest over', body, true) : null)).catch(() => null) };
}

async function send(props: WorkoutActivityProps) {
  const json = JSON.stringify(props);
  if (!factory || json === lastSent) return;
  lastSent = json;
  const next = props.line.replace(/^Next: /, '');
  restAlarm(props.restUntil, `${props.exercise} · ${next.charAt(0).toUpperCase()}${next.slice(1)}`);
  try {
    current ??= factory.getInstances()[0] ?? null;
    const stale = props.restUntil ? new Date(props.restUntil) : undefined;
    if (current) await current.update(props, stale);
    else current = factory.start(props, 'aioplanner://workout', stale);
  } catch (e) {
    console.warn('Live Activity', e); // Live Activities can be switched off in Settings
  }
}

export async function endWorkoutActivity() {
  if (!factory) return;
  if (pending) clearTimeout(pending);
  pending = null;
  restAlarm(null, '');
  for (const a of factory.getInstances()) await a.end('immediate').catch(() => {});
  current = null;
  lastSent = '';
}

// the live workout screen, while it's open: it handles taps itself (it knows last time's values and the rest bar)
let screen: ((target: string) => void) | null = null;
/** The workout screen takes the lock screen taps while it's mounted. Returns unregister. */
export function onWorkoutActivityTap(listener: (target: string) => void) {
  screen = listener;
  return () => {
    if (screen === listener) screen = null;
  };
}

/**
 * Taps on the Live Activity's buttons ("tick", "rest-minus", "rest-plus", "rest-skip"), for as long as the app process lives
 * (registered once at the root). With the workout screen open it handles them; otherwise the rest keys are saved here and the
 * card switches to the result it carried for that key (a tick needs the screen: it only switches the card).
 */
export function listenWorkoutActivityTaps(db: SQLiteDatabase) {
  // e.source is the activity's id, not 'WorkoutActivity'; this is the app's only Live Activity, so take every tap but the widgets' water key
  const sub = widgets?.addUserInteractionListener((e) => {
    if (e.target === 'water') return; // src/widgets.ts
    if (__DEV__) console.log(`[live activity] tap ${e.target}${screen ? '' : ' (workout screen closed)'}`);
    if (screen) return screen(e.target);
    restTap(db, e.target).catch((err) => console.warn('Live Activity tap', err));
  });
  if (__DEV__ && !sub) console.log('[live activity] no expo-widgets module in this build: taps are not received');
  return () => sub?.remove();
}

async function restTap(db: SQLiteDatabase, target: string) {
  const w = await activeWorkout(db);
  if (w?.rest_until && target.startsWith('rest-')) {
    const until = target === 'rest-skip' ? null : shiftRest(new Date(w.rest_until).getTime(), target === 'rest-minus' ? -15 : 15);
    await setRestUntil(db, w.id, until);
    restAlarm(until?.getTime() ?? null, 'Time for the next set');
  }
  // the build's native handler has already swapped in the card for this key; let the next send go through even if it matches the old one
  lastSent = '';
}
