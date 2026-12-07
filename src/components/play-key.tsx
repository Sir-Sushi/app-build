import { SymbolView } from 'expo-symbols';
import { Pressable } from 'react-native';
import { keys, keyText } from '@/lib/theme';

/** Starts a workout: a round orange key with a play symbol (44 pt), pressed down like the other keys. */
export function PlayKey({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ ...keys.orange, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
    >
      {/* nudged right: a play triangle looks off-centre when centred by its box */}
      <SymbolView name="play.fill" size={17} tintColor={keyText.orange.title} style={{ marginLeft: 2 }} />
    </Pressable>
  );
}
