import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { DisplayShell } from '@/components/display-panel';
import { Led } from '@/components/led';
import { fmtG, type Nutrients, type Targets } from '@/lib/nutrition';
import { font, orange, paper, space } from '@/lib/theme';

const RING = 84;
const STROKE = 6;
const R = (RING - STROKE) / 2;
const C = 2 * Math.PI * R;

const caps = { fontFamily: font.caps, fontSize: 12, letterSpacing: 1.4, color: paper.displayText, textTransform: 'uppercase' as const };

/** The Food tab's display: calories left in dot-matrix, then protein / carbs / fat left as rings. */
export function FoodDisplay({ tag, eaten, targets, planned }: { tag: string; eaten: Nutrients; targets: Targets | null; planned: number }) {
  if (!targets)
    return (
      <DisplayShell label="No goal set yet">
        <Text style={caps}>{tag}</Text>
        <Text style={{ fontFamily: font.dot, fontSize: 64, lineHeight: 72, color: paper.displayText, marginTop: space.s, paddingRight: 8 }}>{Math.round(eaten.kcal)}</Text>
        <Text style={caps}>kcal eaten · set a goal to see what’s left</Text>
      </DisplayShell>
    );

  const left = Math.round(targets.kcal - eaten.kcal);
  const over = left < 0;
  const macros = [
    { label: 'Protein', left: targets.protein - eaten.protein, goal: targets.protein },
    { label: 'Carbs', left: targets.carbs - eaten.carbs, goal: targets.carbs },
    { label: 'Fat', left: targets.fat - eaten.fat, goal: targets.fat },
  ];
  const extras = [
    eaten.fibre != null ? `Fibre ${fmtG(eaten.fibre)} g` : null,
    eaten.sugar != null ? `Sugar ${fmtG(eaten.sugar)} g` : null,
    eaten.salt != null ? `Salt ${fmtG(eaten.salt)} g` : null,
  ].filter(Boolean);

  return (
    <DisplayShell
      label={`${tag}. ${over ? `${-left} kcal over` : `${left} kcal left`} of ${targets.kcal}. ${macros.map((m) => `${m.label} ${Math.round(m.left)} grams left`).join(', ')}.`}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ borderWidth: 1, borderColor: paper.displayText, paddingHorizontal: 6, paddingVertical: 1 }}>
          <Text style={caps}>{tag}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {planned ? <Text style={{ ...caps, color: paper.displayMute }}>{planned} planned</Text> : null}
          <Led on={over} off={paper.displayTrack} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s, marginTop: space.s }}>
        <Text style={{ fontFamily: font.dot, fontSize: 72, lineHeight: 80, color: over ? orange.top : paper.displayText, paddingRight: 8 }}>{Math.abs(left)}</Text>
        <Text style={caps}>{over ? 'kcal over' : 'kcal left'}</Text>
      </View>
      <Text style={{ ...caps, color: paper.displayMute }}>
        {targets.kcal} goal − {Math.round(eaten.kcal)} food
      </Text>
      <View style={{ flexDirection: 'row', gap: space.m, marginTop: space.m }}>
        {macros.map((m) => {
          const done = Math.min(1, Math.max(0, 1 - m.left / m.goal));
          const ink = m.left < 0 ? orange.top : paper.displayText;
          return (
            <View key={m.label} style={{ flex: 1, alignItems: 'center', gap: space.s }}>
              <Text style={{ ...caps, fontSize: 11 }}>{m.label}</Text>
              <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={RING} height={RING} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
                  <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={paper.displayTrack} strokeWidth={STROKE} fill="none" />
                  {done > 0 ? (
                    <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={ink} strokeWidth={STROKE} fill="none" strokeLinecap="round" strokeDasharray={`${done * C} ${C}`} />
                  ) : null}
                </Svg>
                <Text style={{ fontFamily: font.capsBold, fontSize: 15, color: ink, fontVariant: ['tabular-nums'] }}>
                  {Math.round(Math.abs(m.left))} g
                </Text>
                <Text style={{ ...caps, fontSize: 11, letterSpacing: 1, color: m.left < 0 ? orange.top : paper.displayMute }}>{m.left < 0 ? 'over' : 'left'}</Text>
              </View>
            </View>
          );
        })}
      </View>
      {extras.length ? <Text style={{ ...caps, fontSize: 11, color: paper.displayMute, marginTop: space.s }}>{extras.join(' · ')}</Text> : null}
    </DisplayShell>
  );
}
