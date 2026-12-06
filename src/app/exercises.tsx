import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { HeaderButton } from '@/components/header-button';
import { createExercise, MUSCLES, parseList, searchExercises, type Exercise, type ExerciseKind } from '@/gym';
import { resolvePick } from '@/lib/picker';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

const KINDS: { kind: ExerciseKind; label: string }[] = [
  { kind: 'weight_reps', label: 'Weight × reps' },
  { kind: 'bodyweight', label: 'Bodyweight reps' },
  { kind: 'weighted_bw', label: 'Weighted bodyweight' },
  { kind: 'assisted_bw', label: 'Assisted bodyweight' },
  { kind: 'duration', label: 'Duration' },
  { kind: 'distance_time', label: 'Distance + time (cardio)' },
];

/** The exercise library. mode=pick: tick several and Add; otherwise tap opens the exercise. */
export default function Exercises() {
  const db = useSQLiteContext();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const picking = mode === 'pick';
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<string | null>(null);
  const [list, setList] = useState<(Exercise & { uses: number })[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [version, setVersion] = useState(0);
  const added = useRef(false);

  useEffect(() => {
    searchExercises(db, q, muscle).then(setList);
  }, [db, q, muscle, version]);
  // closing without Add returns nothing to the caller
  useEffect(() => () => {
    if (picking && !added.current) resolvePick([]);
  }, [picking]);

  const add = () => {
    added.current = true;
    resolvePick(chosen);
    router.back();
  };

  const create = () =>
    Alert.prompt('New exercise', 'Name', (name) => {
      if (!name?.trim()) return;
      ActionSheetIOS.showActionSheetWithOptions({ title: 'How is it logged?', options: [...KINDS.map((k) => k.label), 'Cancel'], cancelButtonIndex: KINDS.length }, async (i) => {
        if (i >= KINDS.length) return;
        const id = await createExercise(db, name.trim(), KINDS[i].kind, muscle, null);
        if (picking) setChosen((c) => [...c, id]);
        setVersion((v) => v + 1);
      });
    });

  return (
    <>
      <Stack.Screen
        options={{
          title: picking ? 'Add exercises' : 'Exercises',
          headerLeft: () => <HeaderButton label={picking ? 'Cancel' : 'Close'} onPress={() => router.back()} />,
          headerRight: () => (picking ? <HeaderButton label={chosen.length ? `Add (${chosen.length})` : 'Add'} filled onPress={add} /> : null),
        }}
      />
      <View style={{ flex: 1, backgroundColor: paper.body }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.l, gap: space.s, zIndex: 1 }}>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search 876 exercises"
            placeholderTextColor={paper.faint}
            clearButtonMode="while-editing"
            autoCorrect={false}
            accessibilityLabel="Search exercises"
            style={{ height: 44, borderRadius: radius.m, backgroundColor: paper.key, paddingHorizontal: space.m, fontFamily: font.medium, fontSize: 16, color: paper.ink, boxShadow: `inset 0 1px 3px rgba(0,0,0,0.12)` }}
          />
          {/* room above/below so the keys' bottom edge and shadow aren't clipped */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, overflow: 'visible' }} contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l, paddingTop: 4, paddingBottom: 10 }}>
            {[null, ...MUSCLES].map((m) => {
              const on = muscle === m;
              return (
                <Pressable key={m ?? 'all'} onPress={() => setMuscle(m)} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ ...(on ? keys.black : keys.light), borderRadius: 16, paddingHorizontal: space.m, height: 32, justifyContent: 'center' }}>
                  <Text style={{ ...type.caps, color: on ? keyText.black.title : paper.ink }}>{m ?? 'All'}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
        <FlatList
          data={list}
          keyExtractor={(e) => e.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 60 }}
          ListHeaderComponent={
            <Pressable onPress={create} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, minHeight: 52 }}>
              <SymbolView name="plus.circle.fill" size={22} tintColor={orange.base} />
              <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>Create exercise{q ? ` “${q}”` : ''}</Text>
            </Pressable>
          }
          renderItem={({ item }) => {
            const on = chosen.includes(item.id);
            const muscles = parseList(item.primary_muscles).join(', ');
            return (
              <Pressable
                onPress={() => {
                  if (!picking) return router.push({ pathname: '/exercise/[id]', params: { id: item.id } });
                  Haptics.selectionAsync();
                  setChosen((c) => (on ? c.filter((x) => x !== item.id) : [...c, item.id]));
                }}
                accessibilityRole={picking ? 'checkbox' : 'button'}
                accessibilityState={picking ? { checked: on } : undefined}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.m,
                  paddingHorizontal: space.l,
                  minHeight: 56,
                  paddingVertical: space.s,
                  borderTopWidth: 1,
                  borderTopColor: paper.hair,
                  backgroundColor: on ? 'rgba(238,90,36,0.10)' : pressed ? 'rgba(0,0,0,0.04)' : 'transparent',
                })}
              >
                <ExerciseThumb id={item.id} images={item.images} name={item.name} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>{item.name}</Text>
                  <Text numberOfLines={1} style={type.caps}>
                    {[muscles, item.equipment, item.uses ? `${item.uses}× done` : null].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {picking ? (
                  <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={24} tintColor={on ? orange.base : paper.faint} />
                ) : (
                  <SymbolView name="chevron.right" size={14} tintColor={paper.faint} />
                )}
              </Pressable>
            );
          }}
        />
      </View>
    </>
  );
}
