import { Text, TurboModuleRegistry, View } from 'react-native';
import { heatData, HEAT } from '@/lib/muscles';
import { font, orange, paper, space, type } from '@/lib/theme';

// The body drawing needs react-native-svg, which is only in builds from 2026-12-02 on.
// shortcut: on an older build this shows the sets-per-muscle bars instead; drop the check once everyone has the new build.
type BodyComp = React.ComponentType<{ data: { slug: string; intensity: number }[]; side: 'front' | 'back'; scale: number; colors: string[]; defaultFill: string; border: string }>;
let Body: BodyComp | null = null;
if (TurboModuleRegistry.get('RNSVGSvgViewModule')) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Body = require('react-native-body-highlighter').default;
}

/** Front + back body, each trained muscle in orange: the more sets, the darker. */
export function MuscleMap({ load, scale = 0.6, legend }: { load: Record<string, number>; scale?: number; legend?: boolean }) {
  const data = heatData(load);
  const trained = Object.entries(load).sort((a, b) => b[1] - a[1]);
  const label = trained.length ? `Muscles trained: ${trained.map(([m, v]) => `${m} ${v} sets`).join(', ')}` : 'No muscles trained';

  if (!Body) return legend === false ? null : <MuscleBars load={load} />;
  return (
    <View accessible accessibilityLabel={label} style={{ alignItems: 'center', gap: space.s }}>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.m }}>
        {(['front', 'back'] as const).map((side) => (
          <Body key={side} data={data} side={side} scale={scale} colors={HEAT} defaultFill="#D9D6CF" border="none" />
        ))}
      </View>
      {legend ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={type.caps}>Less</Text>
          {HEAT.map((c) => (
            <View key={c} style={{ width: 18, height: 8, borderRadius: 2, backgroundColor: c }} />
          ))}
          <Text style={type.caps}>More</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Sets per muscle as bars, most-trained first. */
export function MuscleBars({ load }: { load: Record<string, number> }) {
  const rows = Object.entries(load).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <Text style={{ ...type.small, paddingHorizontal: space.l }}>No working sets yet.</Text>;
  return (
    <View style={{ paddingHorizontal: space.l, gap: 6 }}>
      {rows.map(([m, v], i) => (
        <View key={m} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Text style={{ ...type.caps, width: 92 }}>{m}</Text>
          <View style={{ flex: 1, height: 12, borderRadius: 3, backgroundColor: paper.hair, overflow: 'hidden' }}>
            <View style={{ width: `${(v / max) * 100}%`, height: '100%', backgroundColor: i === 0 ? orange.bottom : orange.base, opacity: 0.4 + 0.6 * (v / max) }} />
          </View>
          <Text style={{ fontFamily: font.capsBold, fontSize: 12, color: paper.ink, width: 34, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{v % 1 ? v.toFixed(1) : v}</Text>
        </View>
      ))}
    </View>
  );
}
