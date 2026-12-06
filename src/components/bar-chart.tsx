import { useState } from 'react';
import { Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useChartScrub } from '@/components/chart-touch';
import { font, orange, paper, space, type } from '@/lib/theme';

/**
 * Plain-View bar chart (no chart library): one bar per value, an optional dashed target line, the last bar
 * (today) in orange. Labels are shown sparsely so 30 or 90 bars stay readable. Drag a finger along it to read each bar; inside a
 * ChartScrollView the drag never scrolls the page.
 */
export function BarChart({ values, labels, target, unit, height = 140 }: { values: number[]; labels: string[]; target?: number; unit: string; height?: number }) {
  const max = Math.max(1, target ?? 0, ...values) * 1.1;
  const every = Math.ceil(values.length / 7); // at most ~7 labels under the bars
  const logged = values.filter((v) => v > 0);
  const [width, setWidth] = useState(0);
  const { sel, gesture } = useChartScrub(values.length, width);
  return (
    <View
      accessible
      accessibilityLabel={`Bar chart, ${values.length} days. Highest ${Math.round(Math.max(0, ...values))} ${unit}${target ? `, target ${Math.round(target)} ${unit}` : ''}. ${logged.length} days logged.`}
      style={{ marginHorizontal: space.l }}
    >
      <GestureDetector gesture={gesture}>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{
          height,
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: values.length > 40 ? 1 : values.length > 14 ? 2 : 6,
        }}
      >
        {values.map((v, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: v > 0 ? Math.max(2, (v / max) * height) : 2,
              borderTopLeftRadius: values.length > 40 ? 1 : 3,
              borderTopRightRadius: values.length > 40 ? 1 : 3,
              backgroundColor:
                i === sel ? orange.base : v <= 0 ? paper.hair : sel == null && i === values.length - 1 ? orange.base : target && v > target ? orange.bottom : paper.ink,
            }}
          />
        ))}
        {target ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: (target / max) * height,
              borderTopWidth: 1,
              borderStyle: 'dashed',
              borderColor: orange.base,
            }}
          >
            <Text
              style={{
                ...type.caps,
                fontSize: 11,
                color: orange.bottom,
                position: 'absolute',
                right: 0,
                bottom: 2,
              }}
            >
              {Math.round(target)} {unit}
            </Text>
          </View>
        ) : null}
        {sel != null ? (
          // the touched bar's value, over the top of the plot while the finger is down
          <Text pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, fontFamily: font.capsBold, fontSize: 13, color: orange.bottom, backgroundColor: paper.body, fontVariant: ['tabular-nums'] }}>
            {Math.round(values[sel])} {unit} · {labels[sel]}
          </Text>
        ) : null}
      </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', marginTop: 4 }}>
        {labels.map((l, i) => (
          <Text
            key={i}
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: font.caps,
              fontSize: 11,
              color: paper.mute,
              textAlign: 'center',
              overflow: 'visible',
            }}
          >
            {(values.length - 1 - i) % every === 0 ? l : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}
