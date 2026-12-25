import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { HeaderButton } from '@/components/header-button';
import { GymWeek } from '@/components/gym-week';
import { KeyRow } from '@/components/key-row';
import { NewRoutineTile, RoutineTile, TileGrid } from '@/components/routine-tile';
import { WorkoutCard } from '@/components/workout-card';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { activeWorkout, createFolder, deleteFolder, deleteRoutine, listFolders, listRoutines, moveRoutine, workoutCards, renameFolder, type Folder, type Routine, type Workout, type WorkoutCard as Card } from '@/gym';
import { fmtShortDay } from '@/lib/dates';
import { beginWorkout } from '@/lib/start-workout';
import { gymWeek, onScheduled, type GymSlot } from '@/scheduler';
import { paper, space, type } from '@/lib/theme';

type RoutineRow = Routine & { exercises: string | null };

export default function Gym() {
  const db = useSQLiteContext();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [routines, setRoutines] = useState<RoutineRow[]>([]);
  const [recent, setRecent] = useState<Card[]>([]);
  const [active, setActive] = useState<Workout | null>(null);
  const [week, setWeek] = useState<GymSlot[]>([]);
  const [now, setNow] = useState(() => Date.now());

  const reload = useCallback(async () => {
    const [f, r, w, a, g] = await Promise.all([listFolders(db), listRoutines(db), workoutCards(db, 1000), activeWorkout(db), gymWeek(db)]);
    setWeek(g);
    setFolders(f);
    setRoutines(r);
    setRecent(w);
    setActive(a);
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  useEffect(() => onScheduled(reload), [reload]); // the scheduler placed or moved gym slots
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const routineMenu = (r: RoutineRow) =>
    ActionSheetIOS.showActionSheetWithOptions({ title: r.name, options: ['Schedule…', 'Move to folder…', 'Delete', 'Cancel'], destructiveButtonIndex: 2, cancelButtonIndex: 3 }, (i) => {
      if (i === 0) {
        const d = new Date();
        d.setHours(d.getHours() + 1, 0, 0, 0);
        router.push({ pathname: '/gym-session', params: { routineId: r.id, name: r.name, start: d.toISOString() } });
      }
      if (i === 1)
        ActionSheetIOS.showActionSheetWithOptions({ title: 'Move to', options: ['No folder', ...folders.map((f) => f.name), 'Cancel'], cancelButtonIndex: folders.length + 1 }, (b) => {
          if (b <= folders.length) moveRoutine(db, r.id, b === 0 ? null : folders[b - 1].id).then(reload);
        });
      if (i === 2)
        Alert.alert('Delete routine?', `“${r.name}”. Past workouts stay.`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => deleteRoutine(db, r.id).then(reload) },
        ]);
    });

  const folderMenu = (f: Folder) =>
    ActionSheetIOS.showActionSheetWithOptions({ title: f.name, options: ['Rename', 'Delete folder', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 }, (i) => {
      if (i === 0) Alert.prompt('Rename folder', undefined, (name) => name?.trim() && renameFolder(db, f.id, name.trim()).then(reload), 'plain-text', f.name);
      if (i === 1) deleteFolder(db, f.id).then(reload); // its routines move to "no folder"
    });

  const newFolder = () => Alert.prompt('New folder', 'e.g. Push Pull Legs', (name) => name?.trim() && createFolder(db, name.trim()).then(reload));

  // tap the tile to edit it; play starts it; hold it for the rest
  const routineTile = (r: RoutineRow) => (
    <RoutineTile
      key={r.id}
      name={r.name}
      exercises={r.exercises}
      onOpen={() => router.push({ pathname: '/routine', params: { id: r.id } })}
      onStart={() => beginWorkout(db, r.id)}
      onMenu={() => routineMenu(r)}
    />
  );
  const loose = routines.filter((r) => r.folder_id == null || !folders.some((f) => f.id === r.folder_id));

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: 120 }}>
      <PaperTitle
        title="Gym"
        left={recent[0] ? `Last: ${recent[0].name}, ${fmtShortDay(new Date(recent[0].start))}` : 'No workouts yet'}
        actions={
          <>
            <HeaderButton icon="chart.xyaxis.line" label="Statistics" onPress={() => router.push('/stats')} />
            <HeaderButton icon="ruler" label="Body weight and measurements" onPress={() => router.push('/body')} />
            <HeaderButton icon="list.bullet" label="Exercise library" onPress={() => router.push('/exercises')} />
          </>
        }
      />
      <View style={{ height: space.l }} />
      {active ? (
        <KeyRow tone="orange" title={`Resume: ${active.name}`} sub={`Running for ${Math.max(1, Math.round((now - new Date(active.start).getTime()) / 60000))} min`} live onPress={() => router.push('/workout')} />
      ) : (
        <KeyRow tone="orange" title="Start empty workout" sub="Add exercises as you go" onPress={() => beginWorkout(db)} />
      )}

      <SectionHead title="This week" meta={week.length ? `${week.filter((g) => g.done).length} of ${week.length} done` : undefined} />
      {!week.length ? <Text style={{ ...type.small, paddingHorizontal: space.l }}>No gym planned this week.</Text> : null}
      {week.length ? (
        <GymWeek
          week={week}
          now={new Date(now)}
          // a done workout opens its details; a planned one opens its routine (fill in an empty one)
          onOpen={(g) =>
            g.workoutId != null
              ? router.push({ pathname: '/history/[id]', params: { id: g.workoutId } })
              : g.routineId != null && router.push({ pathname: '/routine', params: { id: g.routineId } })
          }
          onStart={active ? undefined : (g) => beginWorkout(db, g.routineId ?? undefined)}
        />
      ) : null}

      <SectionHead
        title="Routines"
        right={
          <Pressable onPress={newFolder} hitSlop={12} accessibilityRole="button">
            <Text style={{ ...type.caps, color: paper.ink }}>+ Folder</Text>
          </Pressable>
        }
      />
      <TileGrid>
        {loose.map(routineTile)}
        <NewRoutineTile onPress={() => router.push('/routine')} />
      </TileGrid>
      {folders.map((f) => (
        <View key={f.id}>
          <Pressable onPress={() => folderMenu(f)} accessibilityRole="button" accessibilityHint="Rename or delete folder" style={{ paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.s }}>
            <Text style={{ ...type.caps, color: paper.ink }}>
              {f.name} · {routines.filter((r) => r.folder_id === f.id).length}
            </Text>
          </Pressable>
          <TileGrid>{routines.filter((r) => r.folder_id === f.id).map(routineTile)}</TileGrid>
        </View>
      ))}

      {recent.length ? (
        <>
          <SectionHead title="Workouts" meta={`${recent.length}`} />
          {recent.map((w) => (
            <WorkoutCard key={w.id} w={w} />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}
