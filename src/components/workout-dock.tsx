import { router } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Led } from '@/components/led';
import { fmtDuration } from '@/lib/lifting';
import { font, keys, paper, space, type } from '@/lib/theme';

export type DockedWorkout = { start: string; exercise: string | null };

const elapsedText = (start: string, now: number) => {
  const sec = Math.max(0, Math.floor((now - new Date(start).getTime()) / 1000));
  return sec >= 3600 ? `${Math.floor(sec / 3600)}:${fmtDuration(sec % 3600).padStart(5, '0')}` : fmtDuration(sec);
};

/**
 * The running workout, docked above the tab bar (iOS 26 tab bar accessory): open it, see the time and the exercise
 * you're on, or discard it. iOS renders this twice (full and inline, when the tab bar shrinks on scroll), so it keeps
 * no state of its own beyond the clock.
 */
export function WorkoutDock({ workout, onDiscard }: { workout: DockedWorkout; onDiscard: () => void }) {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const time = elapsedText(workout.start, now);
  const open = () => router.push('/workout');

  if (placement === 'inline')
    return (
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`Workout, ${time}. Open`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, paddingHorizontal: space.m }}>
        <Led on />
        <Text style={{ ...type.item, fontVariant: ['tabular-nums'] }}>{time}</Text>
      </Pressable>
    );

  // spacing after the reference: round keys as tall as the bar less 8 pt all round, 16 pt to the text
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', padding: space.s, gap: space.l }}>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Workout, ${time}${workout.exercise ? `, ${workout.exercise}` : ''}. Open`}
        style={{ flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: space.l }}
      >
        <View style={{ ...keys.light, height: '100%', aspectRatio: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name="chevron.up" size={16} weight="semibold" tintColor={paper.ink} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Led on />
            <Text numberOfLines={1} style={{ ...type.item, fontVariant: ['tabular-nums'] }}>
              Workout <Text style={{ fontFamily: font.medium, color: paper.mute }}>{time}</Text>
            </Text>
          </View>
          {workout.exercise ? (
            <Text numberOfLines={1} style={type.small}>
              {workout.exercise}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onDiscard}
        accessibilityRole="button"
        accessibilityLabel="Discard workout"
        hitSlop={8} // reaches 44 pt even if iOS makes the bar shorter
        style={{ ...keys.light, height: '100%', aspectRatio: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}
      >
        <SymbolView name="trash" size={16} weight="semibold" tintColor="#D93A1E" />
      </Pressable>
    </View>
  );
}
