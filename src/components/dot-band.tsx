import { useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { Phase } from '@/assistant/use-jarvis';
import { orange, paper } from '@/lib/theme';

const COLS = 32;
const ROWS = 7;
const MID = 3;
const FRAME_MS = 70; // about 14 pictures a second: it should step like a dot display, not flow
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** How far each column is lit (0–1). Listening follows the microphone, thinking is a light running across, speaking a slow wave. */
function lit(phase: Phase, i: number, t: number, level: number) {
  'worklet';
  const arch = Math.sin((Math.PI * (i + 0.5)) / COLS);
  if (phase === 'listening') return arch * (0.12 + level * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.9 + t * 5) * Math.cos(i * 0.37 - t * 3))));
  if (phase === 'speaking') return arch * (0.3 + 0.55 * Math.abs(Math.sin(i * 0.45 - t * 4)));
  if (phase === 'thinking' || phase === 'connecting') return Math.max(0, 1 - Math.abs(i - ((t * 0.9) % 1.2) * COLS) / 3) * 0.5;
  return 0;
}

/** The dots for one picture as one path. `part`: every dot, only the middle row, or only the rows around it. */
function dots(width: number, part: 'all' | 'middle' | 'outer', on: (i: number) => number) {
  'worklet';
  const step = width / COLS;
  const r = step * 0.36;
  let d = '';
  for (let i = 0; i < COLS; i++) {
    const l = on(i);
    for (let j = 0; j < ROWS; j++) {
      const away = Math.abs(j - MID);
      if ((part === 'middle' && away) || (part === 'outer' && !away) || l <= 0.04 || away > l * (MID + 0.5)) continue;
      d += `M${((i + 0.5) * step - r).toFixed(1)} ${((j + 0.5) * step).toFixed(1)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
    }
  }
  return d || 'M0 0';
}

/**
 * Jarvis' level meter: 32 × 7 dots like the day strip on Today, drawn on the UI thread. Orange is the user's voice; while Jarvis
 * speaks only the middle row is orange and the rest off-white. Decorative: the status above says the same in words. Under Reduce
 * Motion it holds one still picture per state.
 */
export function DotBand({ phase, level }: { phase: Phase; level: SharedValue<number> }) {
  const [width, setWidth] = useState(0);
  const still = useReducedMotion();
  const t = useSharedValue(0.7);
  const smooth = useSharedValue(0);
  const moving = phase !== 'idle' && !still;
  useFrameCallback((f) => {
    if (!moving) return;
    const next = Math.floor(f.timeSinceFirstFrame / FRAME_MS) * (FRAME_MS / 1000);
    if (next === t.get()) return;
    smooth.set(Math.max(level.get(), smooth.get() * 0.7)); // rises at once, falls back softly
    t.set(next);
  });
  const height = (width / COLS) * ROWS;
  const middle = useAnimatedProps(() => ({ d: dots(width, 'middle', (i) => lit(phase, i, t.get(), still ? 0.6 : smooth.get())) }), [width, phase, still]);
  const outer = useAnimatedProps(() => ({ d: dots(width, 'outer', (i) => lit(phase, i, t.get(), still ? 0.6 : smooth.get())) }), [width, phase, still]);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ aspectRatio: COLS / ROWS }}>
      {width ? (
        <Svg width={width} height={height}>
          <Path d={dots(width, 'all', () => 1)} fill={paper.displayTrack} opacity={0.75} />
          <AnimatedPath animatedProps={middle} fill={orange.base} />
          <AnimatedPath animatedProps={outer} fill={phase === 'speaking' ? paper.displayText : orange.base} />
        </Svg>
      ) : null}
    </View>
  );
}
