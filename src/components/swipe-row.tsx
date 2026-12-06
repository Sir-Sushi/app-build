import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { orange, paper, radius, space } from '@/lib/theme';

export const SWIPE_AT = 80; // px past which a release triggers the action
const FLICK = 900; // px/s: a fast flick triggers it too
const tick = () => Haptics.selectionAsync();
const spring = { damping: 22, stiffness: 260 };

/** Swipe pan settings shared by rows and timeline blocks: starts on a 12 px sideways move, tolerates a diagonal finger. */
export const SWIPE_OFFSET_X: [number, number] = [-12, 12];
export const SWIPE_FAIL_Y: [number, number] = [-24, 24];

/** Decide on release: -1 = left action, 1 = right action, 0 = spring back. */
export function swipeDecision(x: number, vx: number, hasLeft: boolean, hasRight: boolean) {
  'worklet';
  if (hasLeft && (x < -SWIPE_AT || (x < -20 && vx < -FLICK))) return -1;
  if (hasRight && (x > SWIPE_AT || (x > 20 && vx > FLICK))) return 1;
  return 0;
}

type Props = {
  children: React.ReactNode;
  onSwipeLeft?: () => void; // e.g. delete
  onSwipeRight?: () => void; // e.g. complete
  leftIcon?: SFSymbol; // shown under the row when swiping left
  rightIcon?: SFSymbol;
  /** Slide the row out before a left action (deletes), instead of springing back. */
  removeOnLeft?: boolean;
};

/** A row that follows the finger sideways 1:1; past 80 px (or on a flick) it runs the action. */
export function SwipeRow({ children, onSwipeLeft, onSwipeRight, leftIcon = 'trash.fill', rightIcon = 'checkmark', removeOnLeft = true }: Props) {
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const armed = useSharedValue(0); // -1 / 0 / 1: which side is past the threshold (for the tick)

  const pan = usePanGesture({
    enabled: !!(onSwipeLeft || onSwipeRight),
    activeOffsetX: SWIPE_OFFSET_X,
    failOffsetY: SWIPE_FAIL_Y,
    onUpdate: (e) => {
      'worklet';
      let next = e.translationX;
      if (!onSwipeLeft) next = Math.max(0, next);
      if (!onSwipeRight) next = Math.min(0, next);
      x.set(next);
      const side = next < -SWIPE_AT ? -1 : next > SWIPE_AT ? 1 : 0;
      if (side !== armed.get()) {
        armed.set(side);
        if (side) scheduleOnRN(tick);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      const d = swipeDecision(x.get(), e.velocityX, !!onSwipeLeft, !!onSwipeRight);
      armed.set(0);
      if (d === -1 && onSwipeLeft) {
        if (removeOnLeft) x.set(withTiming(-width, { duration: 180 }, () => scheduleOnRN(onSwipeLeft)));
        else {
          x.set(withSpring(0, spring));
          scheduleOnRN(onSwipeLeft);
        }
      } else if (d === 1 && onSwipeRight) {
        x.set(withSpring(0, spring));
        scheduleOnRN(onSwipeRight);
      } else x.set(withSpring(0, spring));
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const leftBg = useAnimatedStyle(() => ({ opacity: x.get() < 0 ? 1 : 0 }));
  const rightBg = useAnimatedStyle(() => ({ opacity: x.get() > 0 ? 1 : 0 }));
  const leftIconStyle = useAnimatedStyle(() => ({ transform: [{ scale: x.get() < -SWIPE_AT ? 1.15 : 0.9 }] }));
  const rightIconStyle = useAnimatedStyle(() => ({ transform: [{ scale: x.get() > SWIPE_AT ? 1.15 : 0.9 }] }));

  return (
    <View>
      {onSwipeLeft ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.m, backgroundColor: paper.ink, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: space.xl }, leftBg]}>
          <Animated.View style={leftIconStyle}>
            <SymbolView name={leftIcon} tintColor="#FFFFFF" size={22} weight="bold" />
          </Animated.View>
        </Animated.View>
      ) : null}
      {onSwipeRight ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.m, backgroundColor: orange.base, alignItems: 'flex-start', justifyContent: 'center', paddingHorizontal: space.xl }, rightBg]}>
          <Animated.View style={rightIconStyle}>
            <SymbolView name={rightIcon} tintColor="#FFFFFF" size={22} weight="bold" />
          </Animated.View>
        </Animated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}
