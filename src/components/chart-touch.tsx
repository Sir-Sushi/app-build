import * as Haptics from 'expo-haptics';
import { useNavigation } from 'expo-router';
import { createContext, use, useCallback, useEffect, useState } from 'react';
import type { ScrollViewProps } from 'react-native';
import { ScrollView, usePanGesture, type PanGesture } from 'react-native-gesture-handler';

// keyed by handler tag: the gesture object changes on every render, its tag (all `requireToFail` reads) never does
const Charts = createContext<((g: PanGesture, on: boolean) => void) | null>(null);

/**
 * The page around charts. A finger that lands on a chart drags in the chart, never the page: the page's scroll waits for
 * every chart's pan to fail (Gesture Handler `requireToFail`, decided natively, so there is no race with the scroll).
 */
export function ChartScrollView(props: ScrollViewProps) {
  const [charts, setCharts] = useState<PanGesture[]>([]);
  const register = useCallback(
    (g: PanGesture, on: boolean) => setCharts((cs) => [...cs.filter((c) => c.handlerTag !== g.handlerTag), ...(on ? [g] : [])]),
    [],
  );
  return (
    <Charts value={register}>
      <ScrollView {...props} requireToFail={charts} />
    </Charts>
  );
}

/**
 * Touch for a chart of `count` points across `width`: drag (from the first touch) to pick the point under the finger, with a
 * tick per point. Wrap the plot in <GestureDetector gesture={gesture}>; `sel` is the picked index while the finger is down.
 */
export function useChartScrub(count: number, width: number, pad = 0) {
  const [sel, setSel] = useState<number | null>(null);
  const register = use(Charts);
  const navigation = useNavigation();
  const pick = (px: number) => {
    const i = count < 2 ? 0 : Math.max(0, Math.min(count - 1, Math.round(((px - pad) / (width - 2 * pad)) * (count - 1))));
    setSel((old) => {
      if (old !== i) Haptics.selectionAsync();
      return i;
    });
  };
  const gesture = usePanGesture({
    runOnJS: true,
    minDistance: 0, // the chart owns the finger from touch-down
    onActivate: (e) => {
      navigation.setOptions({ gestureEnabled: false }); // the screen's swipe-back is UIKit's own and can't be told to wait
      pick(e.x);
    },
    onUpdate: (e) => pick(e.x),
    onFinalize: () => {
      setSel(null);
      navigation.setOptions({ gestureEnabled: true });
    },
  });
  useEffect(() => {
    register?.(gesture, true);
    return () => register?.(gesture, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per chart, see Charts
  }, [register, gesture.handlerTag]);
  return { sel, gesture };
}
