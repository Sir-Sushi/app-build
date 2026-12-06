import { useState } from 'react';
import { Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useChartScrub } from '@/components/chart-touch';
import { fmtKg } from '@/lib/lifting';
import { font, orange, paper, space } from '@/lib/theme';

/**
 * Line chart (react-native-svg): one point per value, faint min/max guides, the last point in orange. Labels sparse, like BarChart.
 * Drag a finger along it to read each point (value and its label above the chart); inside a ChartScrollView the drag never scrolls the page.
 */
export function LineChart({ values, labels, unit, height = 120, per = 'sessions' }: { values: number[]; labels: string[]; unit: string; height?: number; per?: string }) {
  const [width, setWidth] = useState(0);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, max);
  const pad = 6;
  const { sel, gesture } = useChartScrub(values.length, width, pad);
  const x = (i: number) => (values.length < 2 ? width / 2 : pad + (i * (width - 2 * pad)) / (values.length - 1));
  const y = (v: number) => (max === min ? height / 2 : pad + ((max - v) * (height - 2 * pad)) / (max - min));
  const every = Math.ceil(labels.length / 6);
  return (
    <View
      accessible
      accessibilityLabel={`Line chart, ${values.length} ${per}. Lowest ${fmtKg(min)} ${unit}, highest ${fmtKg(max)} ${unit}, latest ${fmtKg(values[values.length - 1] ?? 0)} ${unit}.`}
      style={{ marginHorizontal: space.l }}
    >
      <Text style={{ fontFamily: sel == null ? font.caps : font.capsBold, fontSize: sel == null ? 9 : 13, color: sel == null ? paper.mute : orange.bottom, minHeight: 17 }}>
        {sel == null ? fmtKg(max) : `${fmtKg(values[sel])} ${unit} · ${labels[sel]}`}
      </Text>
      <GestureDetector gesture={gesture}>
      <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width ? (
          <Svg width={width} height={height} pointerEvents="none">
            <Line x1={0} x2={width} y1={y(max)} y2={y(max)} stroke={paper.hair} strokeWidth={1} strokeDasharray="3 3" />
            <Line x1={0} x2={width} y1={y(min)} y2={y(min)} stroke={paper.hair} strokeWidth={1} strokeDasharray="3 3" />
            {sel != null ? <Line x1={x(sel)} x2={x(sel)} y1={0} y2={height} stroke={orange.base} strokeWidth={1} /> : null}
            <Polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={paper.ink} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {values.map((v, i) => (
              <Circle key={i} cx={x(i)} cy={y(v)} r={i === sel ? 5.5 : i === values.length - 1 ? 4.5 : 2.5} fill={i === sel || (sel == null && i === values.length - 1) ? orange.base : paper.ink} />
            ))}
          </Svg>
        ) : null}
      </View>
      </GestureDetector>
      <Text style={{ fontFamily: font.caps, fontSize: 11, color: paper.mute }}>{fmtKg(min)}</Text>
      <View style={{ flexDirection: 'row', marginTop: 2 }}>
        {labels.map((l, i) => (
          <Text key={i} numberOfLines={1} style={{ flex: 1, fontFamily: font.caps, fontSize: 11, color: paper.mute, textAlign: 'center' }}>
            {(labels.length - 1 - i) % every === 0 ? l : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}
