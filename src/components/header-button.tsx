import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Pressable, Text } from 'react-native';
import { font, keys, keyText, orange, paper } from '@/lib/theme';

/** A 44 pt round key (icon), or a text button for modal headers. */
export function HeaderButton({ icon, label, onPress, filled }: { icon?: SFSymbol; label: string; onPress: () => void; filled?: boolean }) {
  if (!icon)
    return (
      <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={label} style={{ paddingHorizontal: 6, minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ fontFamily: font.title, fontSize: 17, color: filled ? orange.bottom : paper.ink }}>{label}</Text>
      </Pressable>
    );
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        ...keys[filled ? 'orange' : 'light'],
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateY: pressed ? 2 : 0 }],
      })}
    >
      <SymbolView name={icon} size={19} weight="semibold" tintColor={filled ? keyText.orange.title : paper.ink} />
    </Pressable>
  );
}
