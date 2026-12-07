import { SymbolView } from 'expo-symbols';
import { Pressable, Text, View } from 'react-native';
import { fmtDose } from '@/lib/supplement-time';
import { font, keys, keyText, radius, space, type } from '@/lib/theme';
import { PRESETS } from '@/supplements';

/** The presets as light keys that wrap; the chosen one is black. Also the Food section's empty state. */
export function PresetKeys({ onPick, selected, custom }: { onPick: (key: string) => void; selected?: string; custom?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
      {[...PRESETS.map((p) => ({ key: p.key, label: p.name, sub: fmtDose(p.dose, p.unit) })), ...(custom ? [{ key: 'custom', label: 'Custom', sub: null }] : [])].map((p) => {
        const on = p.key === selected;
        const tone = on ? 'black' : 'light';
        return (
          <Pressable
            key={p.key}
            onPress={() => onPick(p.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={p.sub ? `${p.label}, ${p.sub}` : 'Custom supplement'}
            style={({ pressed }) => ({
              ...keys[tone],
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.xs,
              minHeight: 44,
              paddingHorizontal: space.m,
              borderRadius: radius.m,
              borderCurve: 'continuous',
              transform: [{ translateY: pressed ? 2 : 0 }],
            })}
          >
            {p.key === 'custom' ? <SymbolView name="plus" size={13} weight="bold" tintColor={keyText[tone].title} /> : null}
            <Text style={{ fontFamily: font.title, fontSize: 15, color: keyText[tone].title }}>{p.label}</Text>
            {p.sub ? <Text style={{ ...type.caps, color: keyText[tone].sub }}>{p.sub}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
