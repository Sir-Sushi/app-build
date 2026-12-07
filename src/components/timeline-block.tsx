import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import {
  GestureDetector,
  GestureStateManager,
  useCompetingGestures,
  useExclusiveGestures,
  useLongPressGesture,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { SWIPE_AT, SWIPE_FAIL_Y, SWIPE_OFFSET_X, swipeDecision } from '@/components/swipe-row';
import { useDragLock } from '@/lib/drag-lock';
import type { DayKind } from '@/lib/day-items';
import { font, HOUR_HEIGHT, keys, keyText, kindColors, orange, paper, radius, type KeyTone } from '@/lib/theme';

const SNAP_MIN = 15;
const EDGE = 90; // px from the top/bottom where auto-scroll kicks in
const MAX_SPEED = 14; // px per frame

const pxToMin = (px: number) => {
  'worklet';
  return Math.round((px / HOUR_HEIGHT) * 60 / SNAP_MIN) * SNAP_MIN;
};
const hhmm = (min: number) => {
  'worklet';
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h < 10 ? '0' : ''}${h}:${mm < 10 ? '0' : ''}${mm}`;
};
const lift = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
const tick = () => Haptics.selectionAsync();
const thud = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);

const KIND_LABEL = { meal: 'Meal', workout: 'Workout', homework: 'Homework', study: 'Study', task: 'Task', event: 'Event', supplement: 'Supplement' } as const;


type Props = {
  top: number;
  height: number;
  left: string;
  width: string;
  tone: KeyTone;
  /** What it is: a small symbol badge, like the Day rail on Today. */
  kind?: DayKind;
  title: string;
  subtitle?: string;
  done?: boolean;
  draggable: boolean;
  startMin: number; // minutes into the day, for the live time label
  endMin: number;
  minDy: number; // drag limits: the block stays inside the timeline
  maxDy: number;
  onPress: () => void;
  /** Minutes to shift the start and to add to the duration (multiples of 15). */
  onCommit: (moveMin: number, resizeMin: number) => Promise<unknown>;
  /** Swipe left far enough → delete (with undo). */
  onDelete?: () => void;
};

/**
 * One event or task on the timeline. Tap opens it. Hold it (buzz), then drag up or down in the same
 * touch to move it; near the screen edge the day scrolls along. Hold the grip at the bottom to change
 * the end. A label shows the new time, snapping to 15 minutes. Swipe left to delete.
 */
export function TimelineBlock(p: Props) {
  const { top, height, left, width, tone, kind, title, subtitle, done, draggable, startMin, endMin, minDy, maxDy, onPress, onCommit, onDelete } = p;
  const ctx = useDragLock();
  const { height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const topEdge = insets.top + EDGE;
  const bottomEdge = winH - insets.bottom - 60 - EDGE; // above the tab bar

  const fingerDy = useSharedValue(0); // finger movement, px
  const fingerDh = useSharedValue(0);
  const swipeX = useSharedValue(0);
  const mode = useSharedValue(0); // 0 idle, 1 moving, 2 resizing
  const held = useSharedValue(false);
  const dragging = useSharedValue(false);
  const lastSnap = useSharedValue(0);

  // Where the block is drawn: finger movement plus however far the day auto-scrolled, kept in bounds.
  const moveNow = () => {
    'worklet';
    const extra = mode.get() === 1 && ctx ? ctx.scrollDelta.get() : 0;
    return Math.min(Math.max(fingerDy.get() + extra, minDy), maxDy);
  };
  const resizeNow = () => {
    'worklet';
    const extra = mode.get() === 2 && ctx ? ctx.scrollDelta.get() : 0;
    return Math.max(fingerDh.get() + extra, (SNAP_MIN / 60) * HOUR_HEIGHT - height);
  };

  // the time shown while dragging: set from JS on each 15-min snap (an animated TextInput didn't redraw on the new architecture)
  const [label, setLabel] = useState('');
  const showLabel = (move: number, longer: number) => setLabel(`${hhmm(startMin + move)} – ${hhmm(endMin + move + longer)}`);

  const saving = useRef(false);
  const commit = (moveMin: number, resizeMin: number) => {
    if (saving.current && !moveMin && !resizeMin) return; // a gesture ending twice must not snap back mid-save
    const reset = () => {
      fingerDy.set(0);
      fingerDh.set(0);
    };
    if (!moveMin && !resizeMin) return reset();
    saving.current = true;
    onCommit(moveMin, resizeMin).finally(() => {
      saving.current = false;
      reset();
    });
  };

  const begin = (m: number) => {
    'worklet';
    mode.set(m);
    lastSnap.set(0);
    ctx?.scrollDelta.set(0);
    ctx?.lock.set(1);
    scheduleOnRN(lift);
    scheduleOnRN(showLabel, 0, 0);
  };
  const finish = () => {
    'worklet';
    // keep the auto-scroll offset in the finger values so the block doesn't jump before the save lands
    if (mode.get() === 1) fingerDy.set(moveNow());
    if (mode.get() === 2) fingerDh.set(resizeNow());
    mode.set(0);
    held.set(false);
    dragging.set(false);
    ctx?.lock.set(0);
    ctx?.autoSpeed.set(0);
    ctx?.scrollDelta.set(0);
  };
  const follow = (absoluteY: number, px: number) => {
    'worklet';
    // auto-scroll speed grows the deeper the finger is in the edge zone
    let speed = 0;
    if (absoluteY < topEdge) speed = -Math.min(1, (topEdge - absoluteY) / EDGE) * MAX_SPEED;
    else if (absoluteY > bottomEdge) speed = Math.min(1, (absoluteY - bottomEdge) / EDGE) * MAX_SPEED;
    ctx?.autoSpeed.set(speed);
    const s = pxToMin(px);
    if (s !== lastSnap.get()) {
      lastSnap.set(s);
      scheduleOnRN(tick);
      if (mode.get() === 1) scheduleOnRN(showLabel, s, 0);
      else scheduleOnRN(showLabel, 0, s);
    }
  };

  // Hold to pick up…
  const hold = useLongPressGesture({
    enabled: draggable,
    minDuration: 300,
    maxDistance: 12,
    onActivate: () => {
      'worklet';
      held.set(true);
      begin(1);
    },
    onFinalize: () => {
      'worklet';
      if (held.get() && !dragging.get()) finish(); // released without dragging
    },
  });
  // …then the same touch drags. The pan only activates once the hold has fired, so a normal swipe still scrolls.
  const drag = usePanGesture({
    enabled: draggable,
    manualActivation: true,
    onTouchesMove: (e) => {
      'worklet';
      if (held.get() && !dragging.get()) GestureStateManager.activate(e.handlerTag);
    },
    onActivate: () => {
      'worklet';
      dragging.set(true);
    },
    onUpdate: (e) => {
      'worklet';
      fingerDy.set(e.translationY);
      follow(e.absoluteY, moveNow());
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(commit, e.canceled ? 0 : pxToMin(moveNow()), 0);
    },
    onFinalize: () => {
      'worklet';
      finish();
    },
  });
  // Swipe left to delete; competes with the hold, so whichever starts first wins.
  const swipe = usePanGesture({
    enabled: !!onDelete,
    activeOffsetX: SWIPE_OFFSET_X,
    failOffsetY: SWIPE_FAIL_Y,
    onUpdate: (e) => {
      'worklet';
      swipeX.set(Math.min(0, e.translationX));
    },
    onDeactivate: (e) => {
      'worklet';
      if (!e.canceled && onDelete && swipeDecision(swipeX.get(), e.velocityX, true, false) === -1) {
        scheduleOnRN(thud);
        scheduleOnRN(onDelete);
      } else swipeX.set(withSpring(0, { damping: 20, stiffness: 220 }));
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: () => onPress() });
  const blockGesture = useExclusiveGestures(useCompetingGestures(swipe, useSimultaneousGestures(hold, drag)), tap);

  // Bottom grip: hold briefly, then drag to change the end time.
  const resize = usePanGesture({
    enabled: draggable,
    activateAfterLongPress: 150,
    onActivate: () => {
      'worklet';
      begin(2);
    },
    onUpdate: (e) => {
      'worklet';
      fingerDh.set(e.translationY);
      follow(e.absoluteY, resizeNow());
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(commit, 0, e.canceled ? 0 : pxToMin(resizeNow()));
    },
    onFinalize: () => {
      'worklet';
      finish();
    },
  });

  const blockStyle = useAnimatedStyle(() => {
    const moving = mode.get() === 1 ? moveNow() : Math.min(Math.max(fingerDy.get(), minDy), maxDy);
    const extra = mode.get() === 2 ? resizeNow() : fingerDh.get();
    return {
      transform: [{ translateY: moving }, { translateX: swipeX.get() }, { scale: mode.get() === 1 ? 1.03 : 1 }],
      height: Math.max(height + extra, 24),
      zIndex: mode.get() ? 10 : 1,
    };
  });
  const binStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, -swipeX.get() / SWIPE_AT) }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: mode.get() ? 1 : 0 }));


  const t = keyText[tone];
  const compact = height < 56; // one line: title · time
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top, left: left as `${number}%`, width: width as `${number}%`, height }}>
      {onDelete ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', right: 10, top: 0, bottom: 0, justifyContent: 'center' }, binStyle]}>
          <SymbolView name="trash.fill" size={20} tintColor={paper.ink} />
        </Animated.View>
      ) : null}
      <GestureDetector gesture={blockGesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={`${kind ? `${KIND_LABEL[kind]}, ` : ''}${title}${subtitle ? `, ${subtitle}` : ''}${done ? ', done' : ''}`}
          accessibilityHint={draggable ? 'Hold, then drag up or down to move. Swipe left to delete.' : undefined}
          style={[{ position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 2, paddingBottom: 3 }, blockStyle]}
        >
          <View
            style={{
              ...keys[tone],
              flex: 1,
              borderRadius: radius.s + 2,
              borderCurve: 'continuous',
              paddingHorizontal: 10,
              paddingVertical: compact ? 4 : 8,
              flexDirection: 'row',
              alignItems: compact ? 'center' : 'flex-start',
              gap: 8,
              opacity: done ? 0.55 : 1,
              overflow: 'hidden',
            }}
          >
            {kind ? (
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: kindColors[kind].face,
                  borderWidth: 1,
                  borderColor: tone === 'light' ? paper.hair : 'rgba(255,255,255,0.35)', // a black badge still shows on a black key
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <SymbolView name={kindColors[kind].symbol as SFSymbol} size={10} weight="semibold" tintColor={kindColors[kind].icon} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              {compact ? (
                <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 14, color: t.title, textDecorationLine: done ? 'line-through' : 'none' }}>
                {title}
                {subtitle ? <Text style={{ fontFamily: font.medium, fontSize: 12, color: t.sub }}>{`  ${subtitle}`}</Text> : null}
              </Text>
            ) : (
              <>
                <Text numberOfLines={2} style={{ fontFamily: font.title, fontSize: 15, color: t.title, textDecorationLine: done ? 'line-through' : 'none' }}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 12, color: t.sub, marginTop: 2 }}>
                    {subtitle}
                  </Text>
                ) : null}
              </>
            )}
            </View>
          </View>

          {/* Live time while dragging */}
          <Animated.View
            pointerEvents="none"
            style={[
              { position: 'absolute', top: -30, right: 4, backgroundColor: orange.base, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, boxShadow: '0 4px 10px rgba(238,90,36,0.35)' },
              labelStyle,
            ]}
          >
            <Text style={{ fontFamily: font.capsBold, fontSize: 14, color: keyText.orange.title, fontVariant: ['tabular-nums'] }}>{label || `${hhmm(startMin)} – ${hhmm(endMin)}`}</Text>
          </Animated.View>

          {draggable ? (
            <GestureDetector gesture={resize}>
              <View accessibilityLabel="Change end time" style={{ position: 'absolute', left: 0, right: 0, bottom: -8, height: 22, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 30, height: 4, borderRadius: 2, backgroundColor: t.sub }} />
              </View>
            </GestureDetector>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
