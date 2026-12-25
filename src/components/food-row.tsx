import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { SwipeRow } from '@/components/swipe-row';
import type { FoodLog } from '@/food';
import { fmtG } from '@/lib/nutrition';
import { font, paper, radius, space } from '@/lib/theme';

/** One diary entry as a glass row: name, portion + macros, kcal. Tap to change the portion, swipe left to delete.
 * `flat`: a plain light face instead of glass, for a row that already sits on a glass panel. */
export function FoodRow({ log, onDelete, flat }: { log: FoodLog; onDelete: () => void; flat?: boolean }) {
  const Face = flat ? View : Glass;
  const planned = !!log.planned;
  const sub = [log.grams != null ? `${fmtG(log.grams)} g` : 'Quick add', `P ${fmtG(log.protein)}`, `C ${fmtG(log.carbs)}`, `F ${fmtG(log.fat)}`, planned ? `planned ${log.time ?? ''}` : null].filter(Boolean).join(' · ');
  return (
    <View style={{ marginHorizontal: space.l, marginBottom: space.s }}>
      <SwipeRow onSwipeLeft={onDelete}>
        <Face style={{ borderRadius: radius.m, borderCurve: 'continuous', overflow: 'hidden', ...(flat ? { backgroundColor: paper.key } : { opacity: planned ? 0.6 : 1 }) }}>
          <Pressable
            onPress={() => router.push({ pathname: '/food-portion', params: { logId: log.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${log.name}, ${Math.round(log.kcal)} kcal, ${sub}`}
            accessibilityHint="Tap to change the portion, swipe left to delete"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.m, minHeight: 52, paddingVertical: space.s, backgroundColor: pressed ? 'rgba(0,0,0,0.04)' : 'transparent' })}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>
                {log.name}
              </Text>
              <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 13, color: paper.mute }}>
                {sub}
              </Text>
            </View>
            <Text style={{ fontFamily: font.capsBold, fontSize: 16, color: paper.ink, fontVariant: ['tabular-nums'] }}>{Math.round(log.kcal)}</Text>
          </Pressable>
        </Face>
      </SwipeRow>
    </View>
  );
}
