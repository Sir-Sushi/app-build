import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { Glass } from '@/components/glass';
import { HeaderButton } from '@/components/header-button';
import { KeypadDone, SetHeader, SetRow, setLabel } from '@/components/set-row';
import { DEFAULT_REST_SEC, getExercise, getRoutine, listFolders, saveRoutine, type Folder, type RoutineExercise, type TargetSet } from '@/gym';
import { fmtDuration } from '@/lib/lifting';
import { pickRest, pickType } from '@/lib/gym-sheets';
import { pickExercises } from '@/lib/picker';
import { font, orange, paper, radius, space, type } from '@/lib/theme';

const blankSet = (): TargetSet => ({ type: 'normal', weight: null, reps: null, duration_sec: null, distance_m: null });

/** Create (no id) or edit a routine: exercises with target sets and rest. */
export default function RoutineEditor() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const routineId = id ? Number(id) : undefined;
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState<number | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [items, setItems] = useState<RoutineExercise[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listFolders(db).then(setFolders);
    if (!routineId) return;
    getRoutine(db, routineId).then((r) => {
      if (!r) return router.back();
      setName(r.routine.name);
      setFolderId(r.routine.folder_id);
      setItems(r.exercises);
    });
  }, [db, routineId]);

  const addExercises = async () => {
    const ids = await pickExercises();
    const ex = (await Promise.all(ids.map((x) => getExercise(db, x)))).filter((e) => e != null);
    setItems((it) => [...it, ...ex.map((exercise) => ({ exercise, rest_sec: null, sets: [blankSet(), blankSet(), blankSet()] }))]);
  };

  const update = (i: number, f: (re: RoutineExercise) => RoutineExercise) => setItems((it) => it.map((re, j) => (j === i ? f(re) : re)));

  const exerciseMenu = (i: number) => {
    const re = items[i];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: re.exercise.name, options: ['Rest time…', 'Move up', 'Move down', 'Remove', 'Cancel'], destructiveButtonIndex: 3, cancelButtonIndex: 4 },
      (b) => {
        if (b === 0) pickRest(re.rest_sec ?? re.exercise.rest_sec ?? DEFAULT_REST_SEC, (sec) => update(i, (x) => ({ ...x, rest_sec: sec })));
        if (b === 1 && i > 0) setItems((it) => swap(it, i, i - 1));
        if (b === 2 && i < items.length - 1) setItems((it) => swap(it, i, i + 1));
        if (b === 3) setItems((it) => it.filter((_, j) => j !== i));
      },
    );
  };

  const save = async () => {
    if (!name.trim()) return Alert.alert('Give the routine a name');
    if (!items.length) return Alert.alert('Add at least one exercise');
    setSaving(true);
    try {
      await saveRoutine(db, { id: routineId, name: name.trim(), folder_id: folderId, notes: null, exercises: items });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', String(e));
    }
  };

  const folderName = folders.find((f) => f.id === folderId)?.name ?? 'No folder';
  return (
    <>
      <Stack.Screen
        options={{
          title: routineId ? 'Edit routine' : 'New routine',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label={saving ? 'Saving…' : 'Save'} filled onPress={save} />,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.l, paddingBottom: 80 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
        <Glass style={{ borderRadius: radius.l }}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Routine name, e.g. Push day"
            placeholderTextColor={paper.faint}
            autoFocus={!routineId}
            accessibilityLabel="Routine name"
            style={{ fontFamily: font.title, fontSize: 20, color: paper.ink, padding: space.l }}
          />
          <Pressable
            onPress={() =>
              ActionSheetIOS.showActionSheetWithOptions({ title: 'Folder', options: ['No folder', ...folders.map((f) => f.name), 'Cancel'], cancelButtonIndex: folders.length + 1 }, (b) => {
                if (b === 0) setFolderId(null);
                else if (b <= folders.length) setFolderId(folders[b - 1].id);
              })
            }
            style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.l, paddingVertical: space.m, borderTopWidth: 1, borderTopColor: paper.hair }}
          >
            <Text style={type.body}>Folder</Text>
            <Text style={{ ...type.body, color: paper.mute }}>{folderName}</Text>
          </Pressable>
        </Glass>

        {items.map((re, i) => (
          <View key={`${re.exercise.id}-${i}`} style={{ gap: space.s }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, borderTopWidth: 1, borderTopColor: paper.ink, paddingTop: space.s }}>
              <ExerciseThumb id={re.exercise.id} images={re.exercise.images} name={re.exercise.name} size={48} />
              <View style={{ flex: 1 }}>
                <Text style={type.section}>{re.exercise.name}</Text>
                <Text style={type.caps}>Rest {fmtDuration(re.rest_sec ?? re.exercise.rest_sec ?? DEFAULT_REST_SEC)}</Text>
              </View>
              <HeaderButton icon="ellipsis" label={`${re.exercise.name} options`} onPress={() => exerciseMenu(i)} />
            </View>
            <SetHeader kind={re.exercise.kind} live={false} />
            {re.sets.map((s, j) => (
              <SetRow
                key={j}
                kind={re.exercise.kind}
                set={s}
                label={setLabel(re.sets, j)}
                onChange={(v) => update(i, (x) => ({ ...x, sets: x.sets.map((y, k) => (k === j ? { ...y, ...v } : y)) }))}
                onPickType={() => pickType((t) => update(i, (x) => ({ ...x, sets: x.sets.map((y, k) => (k === j ? { ...y, type: t } : y)) })))}
                onDelete={() => update(i, (x) => ({ ...x, sets: x.sets.filter((_, k) => k !== j) }))}
              />
            ))}
            <Pressable onPress={() => update(i, (x) => ({ ...x, sets: [...x.sets, { ...(x.sets[x.sets.length - 1] ?? blankSet()) }] }))} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: space.s }}>
              <Text style={{ ...type.caps, color: orange.bottom }}>+ Add set</Text>
            </Pressable>
          </View>
        ))}

        <Pressable onPress={addExercises} accessibilityRole="button" style={({ pressed }) => ({ borderRadius: radius.m, borderWidth: 1.5, borderStyle: 'dashed', borderColor: paper.mute, minHeight: 52, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>+ Add exercises</Text>
        </Pressable>
      </ScrollView>
      <KeypadDone />
    </>
  );
}

function swap<T>(a: T[], i: number, j: number) {
  const b = [...a];
  [b[i], b[j]] = [b[j], b[i]];
  return b;
}

