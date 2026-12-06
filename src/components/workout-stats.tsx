import { Text, View } from 'react-native';
import { DisplayShell } from '@/components/display-panel';
import { fmtDuration, fmtKg } from '@/lib/lifting';
import { font, paper, space } from '@/lib/theme';

/** The black display with a workout's totals: duration big, then volume, sets, exercises. */
export function WorkoutStats({ durationSec, volume, sets, exercises }: { durationSec: number; volume: number; sets: number; exercises: number }) {
  const h = Math.floor(durationSec / 3600);
  const time = h ? `${h}:${fmtDuration(durationSec % 3600).padStart(5, '0')}` : fmtDuration(durationSec);
  const cells = [
    { label: 'Volume', value: `${fmtKg(volume)} kg` },
    { label: 'Sets', value: `${sets}` },
    { label: 'Exercises', value: `${exercises}` },
  ];
  return (
    <DisplayShell label={`Duration ${time}, volume ${fmtKg(volume)} kilograms, ${sets} sets, ${exercises} exercises`}>
      <Text style={{ fontFamily: font.caps, fontSize: 12, letterSpacing: 1.6, color: paper.displayMute }}>DURATION</Text>
      <Text style={{ fontFamily: font.dot, fontSize: 72, lineHeight: 80, color: paper.displayText }}>{time}</Text>
      <View style={{ flexDirection: 'row', marginTop: space.s, gap: space.s }}>
        {cells.map((c) => (
          <View key={c.label} style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: font.caps, fontSize: 11, letterSpacing: 1.4, color: paper.displayMute }}>{c.label.toUpperCase()}</Text>
            <Text style={{ fontFamily: font.capsBold, fontSize: 20, color: paper.displayText, fontVariant: ['tabular-nums'] }}>{c.value}</Text>
          </View>
        ))}
      </View>
    </DisplayShell>
  );
}
