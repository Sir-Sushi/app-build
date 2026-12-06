import { Pressable, Text, View } from 'react-native';
import { Led } from '@/components/led';
import { SwipeRow } from '@/components/swipe-row';
import { font, keys, keyText, paper, radius, space, type, type KeyTone } from '@/lib/theme';

type Props = {
  tone: KeyTone;
  time?: string;
  title: string;
  sub?: string;
  live?: boolean; // happening now → lit LED
  past?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  /** Swipe left far enough → delete (with undo). Omit for items that can't be deleted. */
  onDelete?: () => void;
  /** Extra control on the right, e.g. a Start key. */
  right?: React.ReactNode;
};

/** One item of the day as a pressable key: time, title, detail, and an LED when it's live. */
export function KeyRow({ tone, time, title, sub, live, past, onPress, onLongPress, onDelete, right }: Props) {
  const t = keyText[tone];
  const key = (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={[time, title, sub, live ? 'now' : null, past ? 'over' : null].filter(Boolean).join(', ')}
      accessibilityHint={onDelete ? 'Swipe left to delete' : undefined}
      style={({ pressed }) => ({
        ...keys[tone],
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        minHeight: 60,
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderRadius: radius.m,
        borderCurve: 'continuous',
        opacity: past ? 0.55 : 1,
        transform: [{ translateY: pressed ? 2 : 0 }],
      })}
    >
      {time ? (
        <Text numberOfLines={1} style={{ ...type.time, color: t.title, minWidth: 48 }}>
          {time}
        </Text>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 16, color: t.title, textDecorationLine: past ? 'line-through' : 'none' }}>
          {title}
        </Text>
        {sub ? (
          <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 13, color: t.sub }}>
            {sub}
          </Text>
        ) : null}
      </View>
      {right ?? (tone !== 'orange' ? <Led on={!!live} off={tone === 'black' ? paper.displayTrack : '#D3D0C9'} /> : null)}
    </Pressable>
  );

  return (
    <View style={{ marginHorizontal: space.l, marginBottom: space.m }}>
      <SwipeRow onSwipeLeft={onDelete}>{key}</SwipeRow>
    </View>
  );
}
