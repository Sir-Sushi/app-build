import { SymbolView } from 'expo-symbols';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { PlayKey } from '@/components/play-key';
import { font, keys, paper, radius, space, type } from '@/lib/theme';

/** Two tiles per row inside the screen's side margins. */
export function useTileWidth() {
  return (useWindowDimensions().width - space.l * 2 - space.m) / 2;
}

/** Tiles in rows of two, inside the screen's margins. */
export function TileGrid({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m, paddingHorizontal: space.l, marginBottom: space.m }}>{children}</View>;
}

const press = (pressed: boolean) => ({ transform: [{ translateY: pressed ? 2 : 0 }] });

/**
 * A routine as a light tile: name, how many exercises, and one action in the corner: play to start it, or "Add" when
 * it's empty. Tap the tile to edit; hold it for Schedule / Move / Delete.
 */
export function RoutineTile({ name, exercises, onOpen, onStart, onMenu }: { name: string; exercises: string | null; onOpen: () => void; onStart: () => void; onMenu: () => void }) {
  const width = useTileWidth();
  const count = exercises ? exercises.split(', ').length : 0;
  return (
    <Pressable
      onPress={onOpen}
      onLongPress={onMenu}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${count ? `${count} exercises: ${exercises}` : 'no exercises yet'}`}
      accessibilityHint="Opens the routine. Hold for more options."
      accessibilityActions={[{ name: 'options', label: 'Schedule, move or delete' }]}
      onAccessibilityAction={onMenu}
      style={({ pressed }) => ({ ...keys.light, width, minHeight: 136, padding: space.m, borderRadius: radius.m, borderCurve: 'continuous', ...press(pressed) })}
    >
      <Text numberOfLines={2} style={{ fontFamily: font.title, fontSize: 17, color: paper.ink }}>
        {name}
      </Text>
      <Text numberOfLines={1} style={{ ...type.small, marginTop: 2 }}>
        {count ? `${count} exercise${count === 1 ? '' : 's'}` : 'Empty'}
      </Text>
      <View style={{ flex: 1, minHeight: space.m }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }} />
        {count ? (
          <PlayKey label={`Start ${name}`} onPress={onStart} />
        ) : (
          <Pressable
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={`Add exercises to ${name}`}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 44, paddingHorizontal: space.m, borderRadius: 22, borderWidth: 1, borderColor: paper.ink, ...press(pressed) })}
          >
            <SymbolView name="plus" size={13} weight="bold" tintColor={paper.ink} />
            <Text style={{ fontFamily: font.title, fontSize: 14, color: paper.ink }}>Add</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

/** The last tile: a dashed outline that makes a new routine. */
export function NewRoutineTile({ onPress }: { onPress: () => void }) {
  const width = useTileWidth();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="New routine"
      style={({ pressed }) => ({ width, minHeight: 136, borderRadius: radius.m, borderCurve: 'continuous', borderWidth: 1.5, borderStyle: 'dashed', borderColor: paper.mute, alignItems: 'center', justifyContent: 'center', gap: space.s, opacity: pressed ? 0.6 : 1 })}
    >
      <SymbolView name="plus" size={20} weight="semibold" tintColor={paper.ink} />
      <Text style={{ fontFamily: font.title, fontSize: 15, color: paper.ink }}>New routine</Text>
    </Pressable>
  );
}
