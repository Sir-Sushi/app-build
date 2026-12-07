import { SymbolView } from 'expo-symbols';
import { Pressable, Text, View } from 'react-native';
import { GlassCase } from '@/components/glass-case';
import { PlayKey } from '@/components/play-key';
import { addDays, fmtDay, fmtTime, sameDay, startOfWeek } from '@/lib/dates';
import { font, orange, paper, radius, space } from '@/lib/theme';
import type { GymSlot } from '@/scheduler';

const caps = { fontFamily: font.caps, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' as const };
const TILE = '#252422'; // a gym day's slot, a step up from the black face
const REST = '#3A3936'; // the dot on a rest day
const weekday = (d: Date, f: 'narrow' | 'short') => d.toLocaleDateString('en-GB', { weekday: f });

/**
 * The gym week as one black display (not keys, so it doesn't read like the routine list below): Mon–Sun columns,
 * each gym day a slot with the part ("CHEST") and its time, a check when done, struck through when missed, a dot on rest
 * days; today's date in orange. Under it the workout that's up today or next, with the Start key.
 */
export function GymWeek({ week, now, onOpen, onStart }: { week: GymSlot[]; now: Date; onOpen: (g: GymSlot) => void; onStart?: (g: GymSlot) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(now), i));
  const up = week.find((g) => !g.done && sameDay(g.start, now)) ?? week.find((g) => !g.done && g.start > now);
  const upToday = !!up && sameDay(up.start, now);
  const left = week.filter((g) => !g.done).length;

  return (
    <GlassCase radius={radius.l} style={{ marginHorizontal: space.l }} faceStyle={{ padding: space.m }}>
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        {days.map((d) => {
          const today = sameDay(d, now);
          // shortcut: one workout per day shown (the scheduler plans at most one); a second one only shows in Workouts
          const g = week.find((x) => sameDay(x.start, d));
          const missed = !!g && !g.done && !today && g.start < now;
          return (
            <View key={d.getDay()} style={{ flex: 1, alignItems: 'center', gap: space.xs }}>
              <Text style={{ ...caps, color: paper.displayMute }}>{weekday(d, 'narrow')}</Text>
              <Text style={{ fontFamily: font.title, fontSize: 15, color: today ? orange.base : paper.displayText }}>{d.getDate()}</Text>
              {g ? (
                <Pressable
                  onPress={() => onOpen(g)}
                  accessibilityRole="button"
                  accessibilityLabel={`${fmtDay(d)}, ${g.title}, ${g.done ? 'done' : missed ? 'missed' : `${fmtTime(g.start)}${g.end ? ` to ${fmtTime(g.end)}` : ''}`}`}
                  style={({ pressed }) => ({
                    alignSelf: 'stretch',
                    height: 72,
                    borderRadius: radius.s,
                    borderCurve: 'continuous',
                    borderWidth: 1,
                    borderColor: today && !g.done ? orange.base : missed ? REST : 'rgba(255,255,255,0.12)',
                    backgroundColor: missed ? 'transparent' : TILE,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: space.xs,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text
                    numberOfLines={1}
                    style={{ ...caps, letterSpacing: 0.5, color: missed ? paper.displayMute : paper.displayText, textDecorationLine: missed ? 'line-through' : 'none' }}
                  >
                    {g.title.split(/\s/)[0]}
                  </Text>
                  {g.done ? (
                    <SymbolView name="checkmark" size={14} weight="bold" tintColor={paper.displayText} />
                  ) : (
                    <Text style={{ ...caps, letterSpacing: 0, color: paper.displayMute, fontVariant: ['tabular-nums'] }}>{fmtTime(g.start)}</Text>
                  )}
                </Pressable>
              ) : (
                <View accessible accessibilityLabel={`${fmtDay(d)}, rest day`} style={{ height: 72, justifyContent: 'center' }}>
                  <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: REST }} />
                </View>
              )}
            </View>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.m, paddingTop: space.m, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
        {up ? (
          <>
            <Pressable onPress={() => onOpen(up)} accessibilityRole="button" style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ ...caps, color: paper.displayMute }}>
                {upToday ? 'Today' : `Next · ${weekday(up.start, 'short')}`} · {fmtTime(up.start)}
                {up.end ? `–${fmtTime(up.end)}` : ''}
              </Text>
              <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 17, color: paper.displayText, marginTop: 2 }}>
                {up.title}
              </Text>
            </Pressable>
            {upToday && onStart ? (
              <PlayKey label={`Start ${up.title}`} onPress={() => onStart(up)} />
            ) : null}
          </>
        ) : (
          <Text style={{ ...caps, color: paper.displayMute, minHeight: 20 }}>{left ? 'Nothing left this week' : 'Week done'}</Text>
        )}
      </View>
    </GlassCase>
  );
}
