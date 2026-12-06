import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { keyText, orange, paper, type KeyTone } from '@/lib/theme';

const SIZE = 26;

/**
 * A task's done mark, like Reminders: an empty ring, filled orange with a white check when done. A short pop on checking
 * confirms it (Reanimated follows the system's Reduce Motion). On a black or orange key (`key`) it takes the key's text colour.
 */
export function TaskCheck({ value, onChange, label, keyTone }: { value: boolean; onChange: (v: boolean) => void; label: string; keyTone?: KeyTone }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    if (value) scale.value = withSequence(withTiming(0.85, { duration: 80 }), withSpring(1, { damping: 12, stiffness: 320 }));
  }, [value, scale]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const onColor = keyTone && keyTone !== 'light';
  const ring = onColor ? keyText[keyTone].title : paper.mute;
  const fill = onColor ? keyText[keyTone].title : orange.base;
  const mark = onColor ? (keyTone === 'black' ? paper.black : orange.base) : '#FFFFFF';

  return (
    <Pressable
      onPress={() => {
        Haptics.impactAsync(value ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
        onChange(!value);
      }}
      hitSlop={9} // 26 + 2 × 9 = 44 pt
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
    >
      <Animated.View
        style={[
          {
            width: SIZE,
            height: SIZE,
            borderRadius: SIZE / 2,
            borderWidth: value ? 0 : 2,
            borderColor: ring,
            backgroundColor: value ? fill : 'transparent',
            backgroundImage: value && !onColor ? `linear-gradient(180deg, ${orange.top}, ${orange.bottom})` : undefined,
            alignItems: 'center',
            justifyContent: 'center',
          },
          pop,
        ]}
      >
        {value ? <SymbolView name="checkmark" size={13} weight="bold" tintColor={mark} /> : null}
      </Animated.View>
    </Pressable>
  );
}
