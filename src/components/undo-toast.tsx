import { Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/glass';
import { undo, useUndo } from '@/lib/undo';
import { font, keys, keyText, paper, radius, space } from '@/lib/theme';

/** "Deleted … · Undo" (or Hidden, Added to Tasks), floating above the tab bar for a few seconds after a delete. */
export function UndoToast() {
  const { toast } = useUndo();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  if (!toast) return null;
  return (
    <Animated.View
      entering={reduce ? undefined : FadeInDown.duration(220)}
      exiting={reduce ? undefined : FadeOutDown.duration(180)}
      pointerEvents="box-none"
      style={{ position: 'absolute', left: space.l, right: space.l, bottom: insets.bottom + 72 }}
    >
      <Glass
        accessibilityLiveRegion="polite"
        style={{ borderRadius: radius.xl, borderCurve: 'continuous', flexDirection: 'row', alignItems: 'center', gap: space.m, paddingLeft: space.l, paddingRight: 6, paddingVertical: 6 }}
      >
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 15, color: paper.ink }}>
            {toast.plain ? toast.label : `${toast.verb} “${toast.label}”`}
          </Text>
        </View>
        <Pressable
          onPress={undo}
          accessibilityRole="button"
          accessibilityLabel={toast.plain ? `Undo: ${toast.label}` : `Undo: ${toast.verb.toLowerCase()} ${toast.label}`}
          hitSlop={4}
          style={({ pressed }) => ({ ...keys.orange, borderRadius: 18, paddingHorizontal: space.l, minHeight: 40, justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
        >
          <Text style={{ fontFamily: font.title, fontSize: 15, color: keyText.orange.title }}>Undo</Text>
        </Pressable>
      </Glass>
    </Animated.View>
  );
}
