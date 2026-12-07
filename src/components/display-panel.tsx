import { useEffect, useState } from 'react';
import { Text, View, type ViewStyle } from 'react-native';
import { GlassCase } from '@/components/glass-case';
import { Led } from '@/components/led';
import type { DayKind } from '@/lib/day-items';
import { daySlots, slotKinds, slotRange, STRIP_SLOTS, type Slot } from '@/lib/day-strip';
import { font, kindColors, orange, paper, radius, space } from '@/lib/theme';

const OFF = '#2C2B29'; // unlit LED
const GHOST = '#2E2D2A'; // unlit dots of the clock digits
const SLOT: Record<Slot, string> = {
  free: OFF,
  past: '#4A4945',
  busy: '#6E6C67',
  now: orange.base,
  school: '#C9C6BF', // lessons read brighter than other busy dots
  schoolPast: '#77746E',
  cancelled: 'transparent', // drawn as a dim ring
};
// which colour a half hour takes when several things share it
const DOT_ORDER = ['workout', 'study', 'homework', 'meal', 'supplement', 'task', 'event'] as const satisfies readonly DayKind[];
const LEGEND = { school: 'School', workout: 'Gym', study: 'Study', homework: 'Homework', meal: 'Meals', supplement: 'Supplements', task: 'Tasks', event: 'Events' } as const;
const caps = { fontFamily: font.caps, fontSize: 12, letterSpacing: 1.5, color: paper.displayText, textTransform: 'uppercase' as const };
const clock = { fontFamily: font.dot, fontSize: 72, lineHeight: 78 };

type Span = { start: Date | null; end: Date | null };

/**
 * The black display at the top of Today: date tag, open to-dos as LEDs (up to three lit), a dot-matrix clock
 * whose unlit dots glow faintly, what's next (or the lesson on now), and the day as a row of dots
 * (one per half hour, 07–23) with the school day under a bracket.
 */
export function DisplayPanel({
  next,
  nextLabel = 'Next',
  openTasks,
  items,
  school = [],
}: {
  next: string | null;
  nextLabel?: string;
  openTasks: number;
  items: (Span & { kind: DayKind })[];
  school?: (Span & { cancelled?: boolean })[];
}) {
  const now = useNow();
  const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }).toUpperCase();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const slots = daySlots(items, now, school);
  const kinds = slotKinds(items, now, DOT_ORDER);
  const shown = DOT_ORDER.filter((k) => kinds.includes(k) && k !== 'task' && k !== 'event'); // the legend: coloured kinds on the strip today
  const dot = (s: Slot, i: number) => (kinds[i] && (s === 'busy' || s === 'past') ? kindColors[kinds[i]].dot : SLOT[s]);
  const bracket = slotRange(school, now);

  return (
    <DisplayShell
      label={`${now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}, ${hh}:${mm}. ${next ? `${nextLabel}: ${next}.` : 'Nothing else today.'} ${openTasks} to do.`}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ borderWidth: 1, borderColor: paper.displayText, paddingHorizontal: 6, paddingVertical: 1 }}>
          <Text style={caps}>{date}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {[0, 1, 2].map((i) => (
            <Led key={i} on={i < openTasks} off={OFF} />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.m, marginTop: space.s }}>
        <View>
          <Text style={[clock, { position: 'absolute', color: GHOST }]}>88:88</Text>
          <Text style={[clock, { color: paper.displayText }]}>
            {hh}
            <Text style={{ color: orange.base }}>:</Text>
            {mm}
          </Text>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end', paddingBottom: space.s }}>
          <Text style={[caps, { fontSize: 11, color: paper.displayMute }]}>{nextLabel}</Text>
          <Text numberOfLines={2} style={[caps, { fontSize: 13, letterSpacing: 1, marginTop: 2, textAlign: 'right' }]}>
            {next ?? 'Nothing else today'}
          </Text>
        </View>
      </View>
      {bracket ? <SchoolBracket from={bracket[0]} to={bracket[1]} /> : null}
      <View style={{ flexDirection: 'row', gap: 3, marginTop: bracket ? 3 : space.m + 2 }}>
        {slots.map((s, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              aspectRatio: 1,
              borderRadius: 99,
              backgroundColor: dot(s, i),
              opacity: s === 'past' && kinds[i] ? 0.45 : 1,
              borderWidth: s === 'cancelled' ? 1.5 : 0,
              borderColor: '#4A4945',
              boxShadow: s === 'now' ? `0 0 6px ${orange.base}` : undefined,
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        {[7, 11, 15, 19, 23].map((h) => (
          <Text key={h} style={[caps, { fontSize: 11, color: paper.displayMute }]}>
            {String(h).padStart(2, '0')}
          </Text>
        ))}
      </View>
      {shown.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: 4, marginTop: space.s }}>
          {[...(school.length ? (['school'] as const) : []), ...shown].map((k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: k === 'school' ? SLOT.school : kindColors[k].dot }} />
              <Text style={[caps, { fontSize: 11, color: paper.displayMute }]}>{LEGEND[k]}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </DisplayShell>
  );
}

/** A thin bracket over the school day's dots, labelled SCHOOL (the strip has 3 px gaps, so slot edges are approximate). */
function SchoolBracket({ from, to }: { from: number; to: number }) {
  const pct = (n: number) => `${(n / STRIP_SLOTS) * 100}%` as const;
  return (
    <View style={{ height: 14, marginTop: space.s }}>
      <View
        style={{
          position: 'absolute',
          left: pct(from),
          width: pct(to - from + 1),
          bottom: 0,
          height: 6,
          borderWidth: 1,
          borderBottomWidth: 0,
          borderColor: '#5E5C57',
          alignItems: 'center',
        }}
      >
        <Text style={[caps, { position: 'absolute', top: -8, fontSize: 11, lineHeight: 12, color: paper.displayMute, backgroundColor: paper.displayFace, paddingHorizontal: 4 }]}>
          School
        </Text>
      </View>
    </View>
  );
}

/** The black display under thick Liquid Glass, shared by Today, Food and workouts. `label` makes it one VoiceOver element; leave it out when the display holds buttons. */
export function DisplayShell({ label, children, style }: { label?: string; children: React.ReactNode; style?: ViewStyle }) {
  return (
    <GlassCase radius={radius.xl} label={label} style={{ marginHorizontal: space.l, ...style }} faceStyle={{ padding: space.l + 2 }}>
      {children}
    </GlassCase>
  );
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  return now;
}
