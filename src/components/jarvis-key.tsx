import * as Haptics from 'expo-haptics';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnreadBriefing } from '@/assistant/briefing';
import type { Here } from '@/assistant/context';
import { setPlace } from '@/assistant/wake';
import { Led } from '@/components/led';
import { keys, keyText, space } from '@/lib/theme';

export const JARVIS_KEY = 54;
/** Bottom padding a scrolling screen needs so its last row can be scrolled clear of the key. */
export const JARVIS_ROOM = 120;

/** Opens Jarvis over the current screen, telling it what is being looked at. */
export function openJarvis(here: Here) {
  Haptics.selectionAsync();
  router.push({ pathname: '/jarvis', params: hereParams(here) });
}

export function hereParams({ screen, date, meal, exerciseId, taskId, workoutId }: Here) {
  return { screen, ...(date && { date }), ...(meal && { meal }), ...(exerciseId && { exerciseId }), ...(taskId && { taskId }), ...(workoutId && { workoutId }) };
}

/**
 * The round black key that opens Jarvis, floating at the bottom right (`side="left"` where the right edge holds the screen's own
 * keys). `bottom` is measured from the safe area. A lit LED means a briefing is waiting. Where it goes on each screen: DESIGN.md.
 */
export function JarvisKey({ here, bottom = space.l, side = 'right' }: { here: Here; bottom?: number; side?: 'left' | 'right' }) {
  const insets = useSafeAreaInsets();
  const waiting = useUnreadBriefing();
  const inView = useIsFocused();
  const place = useRef(here); // the object stays the same while the screen shows, so a new render doesn't restart the microphone
  useEffect(() => {
    place.current = here;
  });
  useEffect(() => {
    if (inView) return setPlace(place); // his name opens him where the key does
  }, [inView]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', bottom: insets.bottom + bottom, [side]: space.l }}>
      <Pressable
        onPress={() => openJarvis(here)}
        accessibilityRole="button"
        accessibilityLabel={waiting ? `Jarvis, ${waiting} briefing ready` : 'Jarvis'}
        accessibilityHint="Opens the voice assistant"
        style={({ pressed }) => ({ ...keys.black, width: JARVIS_KEY, height: JARVIS_KEY, borderRadius: JARVIS_KEY / 2, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
      >
        <SymbolView name="waveform" size={24} weight="semibold" tintColor={keyText.black.title} />
        {waiting ? (
          <View style={{ position: 'absolute', top: 8, right: 8 }}>
            <Led on size={9} />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
