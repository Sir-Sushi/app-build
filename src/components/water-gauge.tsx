import * as Haptics from 'expo-haptics';
import { useEffect, useId, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { ClipPath, Defs, Ellipse, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { CUP_ML } from '@/food';
import { font, orange, paper, space, type } from '@/lib/theme';

/** Water as a tray of clear glasses: tap a glass to fill up to it, tap the last full one to empty it. The next glass to drink is ringed orange. */
export function WaterGauge({ ml, goal, onSet }: { ml: number; goal: number; onSet: (ml: number) => void }) {
  const cups = Math.max(1, Math.round(goal / CUP_ML));
  const rows = Math.ceil(cups / 6);
  const perRow = Math.ceil(cups / rows); // balanced rows, at most 6 glasses wide
  const next = Math.floor(ml / CUP_ML); // index of the first glass not full
  const over = ml - goal;
  // the first glass that was empty before this change, so newly filled glasses pour one after another from there
  const [poured, setPoured] = useState({ ml, from: 0 });
  if (poured.ml !== ml) setPoured({ ml, from: Math.floor(poured.ml / CUP_ML) });

  const tap = (i: number) => {
    const full = (i + 1) * CUP_ML;
    const target = ml === full ? i * CUP_ML : full;
    Haptics.impactAsync(target > ml ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Soft);
    onSet(target);
  };

  return (
    <View style={{ marginHorizontal: space.l, gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <Text
          style={{
            fontFamily: font.capsBold,
            fontSize: 28,
            color: paper.ink,
            fontVariant: ['tabular-nums'],
          }}
        >
          {(ml / 1000).toFixed(2)} L
        </Text>
        <Text style={type.caps}>
          of {(goal / 1000).toFixed(1)} L{over > 0 ? ` · ${(over / 1000).toFixed(2)} L extra` : ml >= goal ? ' · done' : ''}
        </Text>
      </View>
      <View style={{ gap: space.m }}>
        {Array.from({ length: rows }, (_, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: space.m }}>
            {Array.from({ length: perRow }, (_, c) => {
              const i = r * perRow + c;
              if (i >= cups) return <View key={i} style={{ flex: 1 }} />; // keeps the last row's glasses the same width
              const fill = Math.min(1, Math.max(0, (ml - i * CUP_ML) / CUP_ML));
              const isNext = i === next && ml < goal;
              return (
                <Pressable
                  key={i}
                  onPress={() => tap(i)}
                  onLongPress={() => {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                    onSet(0);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Glass ${i + 1}, ${fill === 1 ? 'full' : 'empty'}`}
                  accessibilityHint={fill === 1 && ml === (i + 1) * CUP_ML ? 'Tap to empty it. Hold any glass to reset the day.' : `Tap to set water to ${((i + 1) * CUP_ML) / 1000} litres`}
                  style={({ pressed }) => ({ flex: 1, aspectRatio: 2 / 3, transform: [{ translateY: pressed ? 2 : 0 }, { scale: pressed ? 0.97 : 1 }] })}
                >
                  <Tumbler fill={fill} next={isNext} delay={Math.max(0, i - poured.from) * 220} />
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

// The tumbler, in a 60 × 90 box: tapered sides, a thick base, a rim on top.
const TOP = 4; // rim
const BOT = 82; // outside bottom
const FLOOR = 73; // inside bottom (on top of the 9-unit base)
const BRIM = TOP + 3; // highest the water goes
const WALL = 2.2;
const tumbler = (l0: number, r0: number, l1: number, r1: number, top: number, bot: number, rad: number) =>
  `M${l0},${top} L${r0},${top} L${r1},${bot - rad} Q${r1},${bot} ${r1 - rad},${bot} L${l1 + rad},${bot} Q${l1},${bot} ${l1},${bot - rad} Z`;
const OUTER = tumbler(4, 56, 10, 50, TOP, BOT, 6);
const IN_TOP_L = 4 + WALL;
const IN_BOT_L = 4 + 6 * ((FLOOR - TOP) / (BOT - TOP)) + WALL; // the side's taper, at the floor
const INNER = tumbler(IN_TOP_L, 60 - IN_TOP_L, IN_BOT_L, 60 - IN_BOT_L, TOP + 1, FLOOR, 4);

const ARect = Animated.createAnimatedComponent(Rect);
const AEllipse = Animated.createAnimatedComponent(Ellipse);
const ALine = Animated.createAnimatedComponent(Line);

/**
 * One clear glass on the paper, with orange water. When it rises, a thin stream falls from the rim first, then the
 * level pours up; emptying just drains. Animated props run on the UI thread, and only in the glasses whose level
 * changed. Mounts at its level without animating. The next glass to drink has an orange rim.
 */
function Tumbler({ fill, next, delay }: { fill: number; next: boolean; delay: number }) {
  const id = useId().replace(/:/g, ''); // svg ids are per page, so each glass needs its own
  const level = useSharedValue(fill);
  const stream = useSharedValue(0);
  useEffect(() => {
    if (fill === level.value) return;
    if (fill > level.value) {
      stream.value = withDelay(delay, withSequence(withTiming(1, { duration: 140, easing: Easing.in(Easing.quad) }), withTiming(1, { duration: 420 }), withTiming(0, { duration: 180 })));
      level.value = withDelay(delay + 120, withTiming(fill, { duration: 520, easing: Easing.out(Easing.cubic) }));
    } else level.value = withTiming(fill, { duration: 260, easing: Easing.in(Easing.quad) });
  }, [fill, delay, level, stream]);

  const water = useAnimatedProps(() => ({ y: FLOOR - level.value * (FLOOR - BRIM) }));
  // the lighter water surface, as wide as the glass at that height
  const surface = useAnimatedProps(() => {
    const y = FLOOR - level.value * (FLOOR - BRIM);
    const left = IN_TOP_L + (IN_BOT_L - IN_TOP_L) * ((y - TOP - 1) / (FLOOR - TOP - 1));
    return { cy: y, rx: 30 - left, opacity: level.value > 0.01 && level.value < 0.99 ? 1 : 0 };
  });
  const fall = useAnimatedProps(() => ({ y2: TOP + stream.value * (FLOOR - TOP), opacity: stream.value > 0.02 ? 1 : 0 }));

  return (
    <Svg viewBox="0 0 60 90" width="100%" height="100%">
      <Defs>
        <ClipPath id={`${id}c`}>
          <Path d={INNER} />
        </ClipPath>
        <LinearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={orange.top} />
          <Stop offset="1" stopColor={orange.bottom} />
        </LinearGradient>
        <LinearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.55} />
        </LinearGradient>
        <RadialGradient id={`${id}s`} cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor="#000000" stopOpacity={0.2} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      {/* contact shadow on the paper */}
      <Ellipse cx={30} cy={BOT + 2.5} rx={25} ry={4} fill={`url(#${id}s)`} />
      {/* the glass, with the paper showing through */}
      <Path d={OUTER} fill="rgba(255,255,255,0.28)" />
      {/* water: the stream sits under it, so the water hides it below the surface */}
      <ALine animatedProps={fall} x1={30} y1={TOP} x2={30} stroke={orange.top} strokeWidth={2.4} strokeLinecap="round" />
      <ARect animatedProps={water} x={0} width={60} height={90} fill={`url(#${id}w)`} clipPath={`url(#${id}c)`} />
      <AEllipse animatedProps={surface} cx={30} ry={1.8} fill="#FFB08A" />
      {/* inner wall, the thick base, the outline (dark edge + light edge) and a shine down one side */}
      <Path d={INNER} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth={1} />
      <Path d={`M11,${FLOOR} L49,${FLOOR} L49,${BOT - 2} L11,${BOT - 2} Z`} fill={`url(#${id}b)`} />
      <Path d={OUTER} fill="none" stroke="rgba(28,28,27,0.32)" strokeWidth={1} />
      <Path d={OUTER} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={1} translateX={0.6} translateY={0.6} />
      <Line x1={9.5} y1={TOP + 6} x2={14.9} y2={FLOOR - 4} stroke="rgba(255,255,255,0.8)" strokeWidth={2.4} strokeLinecap="round" />
      {/* rim */}
      {next ? null : <Ellipse cx={30} cy={TOP + 0.9} rx={26} ry={2.2} fill="none" stroke="rgba(28,28,27,0.25)" strokeWidth={0.6} />}
      <Ellipse cx={30} cy={TOP} rx={26} ry={2.2} fill="none" stroke={next ? orange.base : 'rgba(255,255,255,0.95)'} strokeWidth={next ? 1.6 : 1} />
    </Svg>
  );
}
