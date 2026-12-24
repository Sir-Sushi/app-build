import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Modal, Pressable, ScrollView, Text, Vibration, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { HeaderButton } from '@/components/header-button';
import { JARVIS_ROOM, JarvisKey } from '@/components/jarvis-key';
import { MuscleMap } from '@/components/muscle-map';
import { Glass } from '@/components/glass';
import { Led } from '@/components/led';
import { KeypadDone, SetHeader, SetRow, previousText, setLabel, setText } from '@/components/set-row';
import {
  activeWorkout,
  addExercises,
  addSet,
  DEFAULT_REST_SEC,
  deleteSet,
  discardWorkout,
  exerciseRecords,
  getRoutine,
  getSet,
  getWorkout,
  insertWarmups,
  loadFromCounts,
  leaveSuperset,
  supersetWithNext,
  previousSets,
  removeExercise,
  renameWorkout,
  restEndsIn,
  shiftRest,
  setDone,
  setRestUntil,
  setWorkoutExerciseNote,
  setWorkoutExerciseRest,
  updateSet,
  type WExercise,
  type Workout,
  type TargetSet,
  type WSet,
} from '@/gym';
import { pickRest, pickType } from '@/lib/gym-sheets';
import { addSession, BAR_KG, fmtDuration, fmtKg, newRecords, platesPerSide, warmupSets, type Records, type SetValues } from '@/lib/lifting';
import { getSetting, setSetting } from '@/db';
import { islandThumb } from '@/lib/island-thumb';
import { nextSet } from '@/lib/next-set';
import { pickExercises } from '@/lib/picker';
import { colors, font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';
import { endWorkoutActivity, onWorkoutActivityTap, showWorkoutActivity, type WorkoutActivityProps } from '@/workout-activity';

type Data = { workout: Workout; exercises: WExercise[] };

const REST_DOCK = 156; // the rest timer's height above the safe area

/** The live workout. Survives closing the app: everything is saved as you go. */
export default function LiveWorkout() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Data | null>(null);
  const [prev, setPrev] = useState<Record<string, WSet[]>>({});
  const [records, setRecords] = useState<Record<string, Records>>({});
  const [targets, setTargets] = useState<Record<string, TargetSet[]>>({}); // routine targets: placeholder when there's no last time
  const [thumbs, setThumbs] = useState<Record<string, string>>({}); // exercise pictures the Dynamic Island can read
  const [now, setNow] = useState(() => Date.now());
  const [pr, setPr] = useState<{ exercise: string; what: string[] } | null>(null);
  const [showRpe, setShowRpe] = useState(false);
  const [bigMap, setBigMap] = useState(false);
  const [restTotal, setRestTotal] = useState<number | null>(null); // for the rest bar's progress; unknown after a reload
  useEffect(() => {
    getSetting(db, 'show_rpe', false).then(setShowRpe);
  }, [db]);

  // opened straight from the lock screen card there is nothing underneath to go back to
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const reload = useCallback(async () => {
    const w = await activeWorkout(db);
    if (!w) return leave();
    const d = await getWorkout(db, w.id);
    if (!d) return;
    setData(d);
    // previous values + records (from finished workouts) for exercises we haven't loaded yet
    const missing = d.exercises.map((e) => e.exercise.id).filter((id, i, a) => a.indexOf(id) === i);
    const [p, r] = await Promise.all([Promise.all(missing.map((id) => previousSets(db, id, w.id))), Promise.all(missing.map((id) => exerciseRecords(db, id, w.id)))]);
    setPrev(Object.fromEntries(missing.map((id, i) => [id, p[i]])));
    if (w.routine_id) {
      const r = await getRoutine(db, w.routine_id);
      if (r) setTargets(Object.fromEntries(r.exercises.map((re) => [re.exercise.id, re.sets])));
    }
    setRecords(Object.fromEntries(missing.map((id, i) => [id, r[i]])));
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  const exerciseIds = (data?.exercises ?? []).map((e) => e.exercise.id).join(',');
  useEffect(() => {
    for (const id of exerciseIds.split(',').filter(Boolean))
      islandThumb(id)
        .then((uri) => uri && setThumbs((t) => (t[id] === uri ? t : { ...t, [id]: uri })))
        .catch(() => {}); // a build without the file system module just keeps the dumbbell
  }, [exerciseIds]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!pr) return;
    const t = setTimeout(() => setPr(null), 3500);
    return () => clearTimeout(t);
  }, [pr]);

  // rest timer (stored on the workout, so it survives a reload)
  const restUntil = data?.workout.rest_until ? new Date(data.workout.rest_until).getTime() : null;
  const restLeft = restUntil ? Math.max(0, Math.ceil((restUntil - now) / 1000)) : 0;
  const wasResting = useRef(false);
  useEffect(() => {
    if (restUntil && restLeft === 0 && wasResting.current) {
      wasResting.current = false;
      Vibration.vibrate(); // one buzz
      if (data) setRestUntil(db, data.workout.id, null).then(reload);
    }
    if (restLeft > 0) wasResting.current = true;
  }, [restLeft, restUntil, data, db, reload]);

  const startRest = async (sec: number) => {
    if (!data || sec <= 0) return;
    const until = restEndsIn(sec);
    setRestTotal(sec);
    await setRestUntil(db, data.workout.id, until);
    reload();
  };
  const changeRest = async (delta: number | null) => {
    if (!data || !restUntil) return;
    if (delta == null) {
      await setRestUntil(db, data.workout.id, null);
    } else {
      const until = shiftRest(restUntil, delta);
      setRestTotal((t) => Math.max(1, (t ?? restLeft) + delta));
      await setRestUntil(db, data.workout.id, until);
    }
    reload();
  };

  // last time's matching set (same type, same position among sets of that type), else the routine's target
  const prevOf = (we: WExercise, i: number): SetValues | undefined => {
    const t = we.sets[i].type;
    const last = prev[we.exercise.id]?.filter((p) => p.type === t)[we.sets.slice(0, i).filter((x) => x.type === t).length];
    const target = targets[we.exercise.id]?.[i];
    const hasValue = (v?: SetValues) => !!v && (v.weight != null || v.reps != null || v.duration_sec != null || v.distance_m != null);
    return hasValue(last) ? last : hasValue(target) ? target : undefined;
  };

  const toggle = async (we: WExercise, original: WSet, i: number, typed: Partial<SetValues> = {}) => {
    const done = !original.done;
    // the stored row, not this render's copy: a field saved on the way to the tick may not have reloaded yet
    const stored = (await getSet(db, original.id)) ?? original;
    let s = { ...stored, ...typed };
    if (Object.keys(typed).length) await updateSet(db, s.id, typed);
    // ticking an empty set uses last time's values
    const p = prevOf(we, i);
    if (done && p) {
      const fill = {
        weight: s.weight ?? p.weight,
        reps: s.reps ?? p.reps,
        duration_sec: s.duration_sec ?? p.duration_sec,
        distance_m: s.distance_m ?? p.distance_m,
      };
      if (fill.weight !== s.weight || fill.reps !== s.reps || fill.duration_sec !== s.duration_sec || fill.distance_m !== s.distance_m) {
        await updateSet(db, s.id, fill);
        s = { ...s, ...fill };
      }
    }
    await setDone(db, s.id, done);
    if (done) {
      // a record beats every finished workout plus the sets already done today
      const today = we.sets.filter((x) => x.done && x.id !== s.id);
      const rec = addSession(records[we.exercise.id] ?? addSession({ heaviest: 0, best1rm: 0, bestSetVolume: 0, bestSessionVolume: 0, mostReps: 0, longest: 0, farthest: 0 }, []), today);
      const what = newRecords(rec, s, we.exercise.kind);
      if (what.length) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setPr({ exercise: we.exercise.name, what });
      }
      await startRest(restAfter(we, i));
    }
    reload();
  };

  // the rest a tick starts: none before a drop set, nor mid-superset (rest only after its last exercise)
  const restAfter = (we: WExercise, i: number) => {
    const group = we.superset != null ? (data?.exercises ?? []).filter((e) => e.superset === we.superset) : [];
    const midSuperset = group.length > 1 && group[group.length - 1].id !== we.id;
    return we.sets[i + 1]?.type === 'drop' || midSuperset ? 0 : (we.rest_sec ?? we.exercise.rest_sec ?? DEFAULT_REST_SEC);
  };

  // the next set to do: in the exercise you're on (the last one you ticked a set in), else the ones after it
  const nextUp = nextSet(data?.exercises ?? []);

  // Lock screen Live Activity: mirrors the next set and the rest timer
  const activityFor = (up: { we: WExercise; i: number } | null, rest: { from: number; until: number } | null) => {
    if (!data) return null;
    const s = up ? up.we.sets[up.i] : null;
    const values = s && up ? (s.weight != null || s.reps != null || s.duration_sec != null || s.distance_m != null ? s : prevOf(up.we, up.i)) : undefined;
    const target = up ? setText(up.we.exercise.kind, values) : '';
    const which = up ? `set ${up.i + 1} of ${up.we.sets.length}` : '';
    return {
      startedAt: new Date(data.workout.start).getTime(),
      exercise: up?.we.exercise.name ?? 'All sets done',
      line: !up ? 'Finish in the app' : rest ? `Next: ${which}${target ? ` (${target})` : ''}` : which[0].toUpperCase() + which.slice(1),
      target: up ? target || 'Tick when done' : '',
      restFrom: rest?.from ?? null,
      restUntil: rest?.until ?? null,
      thumb: up ? (thumbs[up.we.exercise.id] ?? null) : null,
      sets: up ? `${up.i + 1}/${up.we.sets.length}` : '',
    };
  };
  const restFrom = restUntil ? restUntil - (restTotal ?? Math.max(restLeft, 1)) * 1000 : null;

  // the card for a state, carrying what each lock screen key turns it into, two taps deep: the build's native tap handler
  // swaps that in at once, so the keys keep working before the app's JS (rationed in the background) has re-synced the card
  type Rest = { from: number; until: number } | null;
  const cardFor = (exercises: WExercise[], rest: Rest, depth: number, restSec = 0): WorkoutActivityProps | null => {
    const up = nextSet(exercises);
    const p = activityFor(up, rest ?? (restSec ? { from: 0, until: 0 } : null)); // a tick's rest starts when it is tapped: it carries restSec
    if (!p) return null;
    const card: WorkoutActivityProps = restSec ? { ...p, restFrom: null, restUntil: null, restSec } : p;
    if (depth <= 0) return card;
    const next: NonNullable<WorkoutActivityProps['next']> = {};
    if (rest || restSec) {
      next['rest-minus'] = { restShift: -15 };
      next['rest-plus'] = { restShift: 15 };
      const skipped = cardFor(exercises, null, depth - 1);
      if (skipped) next['rest-skip'] = skipped;
    }
    // also while resting: once the rest has run out the card shows the tick
    if (up) {
      const ticked = exercises.map((e) => (e.id === up.we.id ? { ...e, sets: e.sets.map((x, j) => (j === up.i ? { ...x, done: 1, done_at: '9999' } /* the latest tick; a fixed value keeps the card from changing every render */ : x)) } : e));
      const t = cardFor(ticked, null, depth - 1, restAfter(up.we, up.i));
      if (t) next.tick = t;
    }
    return { ...card, next };
  };
  const activity = data ? cardFor(data.exercises, restUntil && restFrom ? { from: restFrom, until: restUntil } : null, 2) : null;
  const activityKey = JSON.stringify(activity); // includes last time's values, which load after the workout
  useEffect(() => {
    if (activity) showWorkoutActivity(activity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityKey]);

  // taps on the Live Activity's buttons: the build's native tap handler has already swapped in the card's next[target]; save the tap, which re-syncs it
  const onTap = useEffectEvent((target: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); // felt only while the app is in front: iOS mutes haptics from the background
    if (target === 'tick' && nextUp) toggle(nextUp.we, nextUp.we.sets[nextUp.i], nextUp.i);
    if (target === 'rest-minus') changeRest(-15);
    if (target === 'rest-plus') changeRest(15);
    if (target === 'rest-skip') changeRest(null);
  });
  useEffect(() => onWorkoutActivityTap((t) => onTap(t)), []);

  const exerciseMenu = (we: WExercise) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: we.exercise.name,
        options: [
          'History & records',
          'Rest time…',
          we.superset != null ? 'Leave superset' : 'Superset with next',
          'Plate calculator',
          'Add warm-up sets',
          showRpe ? 'Hide RPE column' : 'Show RPE column',
          'Remove exercise',
          'Cancel',
        ],
        destructiveButtonIndex: 6,
        cancelButtonIndex: 7,
      },
      (i) => {
        const working = we.sets.find((x) => x.type !== 'warmup' && x.weight)?.weight ?? 0;
        if (i === 0) router.push({ pathname: '/exercise/[id]', params: { id: we.exercise.id } });
        if (i === 1) pickRest(we.rest_sec ?? we.exercise.rest_sec ?? DEFAULT_REST_SEC, (sec) => setWorkoutExerciseRest(db, we.id, sec).then(reload));
        if (i === 2) (we.superset != null ? leaveSuperset(db, we.id) : supersetWithNext(db, data!.workout.id, we.id)).then(reload);
        if (i === 3) {
          const target = we.sets.find((x) => !x.done && x.weight)?.weight ?? working;
          if (!target) return Alert.alert('Plate calculator', 'Enter a weight in a set first.');
          const { plates, rest } = platesPerSide(target);
          Alert.alert(
            `${fmtKg(target)} kg`,
            plates.length
              ? `Each side: ${plates.map(fmtKg).join(' + ')} kg
Bar: ${BAR_KG} kg${
                  rest
                    ? `
${fmtKg(rest)} kg can't be made with standard plates`
                    : ''
                }`
              : `Just the ${BAR_KG} kg bar.`,
          );
        }
        if (i === 4) {
          if (!working) return Alert.alert('Warm-up sets', 'Enter your working weight in a set first.');
          const w = warmupSets(working);
          if (!w.length) return Alert.alert('Warm-up sets', 'This weight is light enough to start directly.');
          insertWarmups(db, we.id, w).then(reload);
        }
        if (i === 5) setSetting(db, 'show_rpe', !showRpe).then(() => setShowRpe(!showRpe));
        if (i === 6) removeExercise(db, we.id).then(reload);
      },
    );

  // Finish opens a confirm screen with the totals; ticking every set isn't required.
  const finish = () => router.push('/workout-finish');

  const discard = () =>
    Alert.alert('Discard workout?', 'Everything logged in this workout is deleted.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          if (data) await discardWorkout(db, data.workout.id);
          await endWorkoutActivity();
          leave();
        },
      },
    ]);

  if (!data) return <View style={{ flex: 1, backgroundColor: paper.body }} />;
  const elapsed = Math.floor((now - new Date(data.workout.start).getTime()) / 1000);
  const doneSets = data.exercises.flatMap((e) => e.sets.filter((s) => s.done && s.type !== 'warmup'));
  const volume = doneSets.reduce((v, s) => v + (s.weight ?? 0) * (s.reps ?? 0), 0);
  const muscleLoad = loadFromCounts(data.exercises.map((e) => ({ ...e.exercise, working: e.sets.filter((x) => x.done && x.type !== 'warmup').length })));

  return (
    <View style={{ flex: 1, backgroundColor: paper.body, paddingTop: insets.top }}>
      {/* top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l, minHeight: 52 }}>
        <HeaderButton icon="chevron.down" label="Minimise workout" onPress={leave} />
        <Pressable
          style={{ flex: 1 }}
          onPress={() => Alert.prompt('Workout name', undefined, (n) => n?.trim() && renameWorkout(db, data.workout.id, n.trim()).then(reload), 'plain-text', data.workout.name)}
          accessibilityRole="button"
          accessibilityHint="Rename"
        >
          <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 20, color: paper.ink }}>
            {data.workout.name}
          </Text>
        </Pressable>
        <HeaderButton
          icon="timer"
          label={restLeft ? 'Rest timer running' : 'Start a rest timer'}
          onPress={() => pickRest(nextUp ? (nextUp.we.rest_sec ?? nextUp.we.exercise.rest_sec ?? DEFAULT_REST_SEC) : DEFAULT_REST_SEC, startRest)}
        />
        <Pressable
          onPress={finish}
          accessibilityRole="button"
          style={({ pressed }) => ({ ...keys.orange, borderRadius: 22, paddingHorizontal: space.l, height: 44, justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
        >
          <Text style={{ fontFamily: font.title, fontSize: 16, color: keyText.orange.title }}>Finish</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + (restLeft ? REST_DOCK + JARVIS_ROOM - 40 : JARVIS_ROOM) }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
        {/* totals: duration, volume, sets, and the muscles worked so far */}
        <View
          accessible
          accessibilityLabel={`Duration ${fmtDuration(elapsed)}, volume ${fmtKg(volume)} kilograms, ${doneSets.length} sets`}
          style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: space.l, paddingVertical: space.m, borderBottomWidth: 1, borderBottomColor: paper.hair }}
        >
          {[
            { label: 'Duration', value: elapsed >= 3600 ? `${Math.floor(elapsed / 3600)}:${fmtDuration(elapsed % 3600).padStart(5, '0')}` : fmtDuration(elapsed), color: orange.bottom },
            { label: 'Volume', value: `${fmtKg(volume)} kg`, color: paper.ink },
            { label: 'Sets', value: String(doneSets.length), color: paper.ink },
          ].map((c) => (
            <View key={c.label} style={{ flex: 1, gap: 2 }}>
              <Text style={type.caps}>{c.label}</Text>
              <Text style={{ fontFamily: font.capsBold, fontSize: 18, color: c.color, fontVariant: ['tabular-nums'] }}>{c.value}</Text>
            </View>
          ))}
          <Pressable
            onPress={() => setBigMap(true)}
            accessibilityRole="button"
            accessibilityLabel="Muscles worked"
            accessibilityHint="Shows the map larger"
            style={({ pressed }) => ({ minWidth: 44, minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
          >
            <MuscleMap load={muscleLoad} scale={0.13} legend={false} />
          </Pressable>
        </View>

        {data.exercises.map((we) => (
          <View key={we.id} style={{ marginHorizontal: space.l, paddingTop: space.l, paddingBottom: space.l, gap: space.s, borderBottomWidth: 1, borderBottomColor: paper.hair }}>
            {/* name row: picture, name (both open history and how-to), options */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <Pressable onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: we.exercise.id } })} accessibilityRole="button" accessibilityLabel={`${we.exercise.name}, history and how-to`}>
                <ExerciseThumb id={we.exercise.id} images={we.exercise.images} name={we.exercise.name} size={44} />
              </Pressable>
              <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: we.exercise.id } })} accessibilityRole="button">
                {we.superset != null ? <Text style={{ ...type.caps, color: orange.bottom }}>Superset {String.fromCharCode(64 + we.superset)}</Text> : null}
                <Text style={type.section}>{we.exercise.name}</Text>
              </Pressable>
              <Pressable
                onPress={() => exerciseMenu(we)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`${we.exercise.name} options`}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <SymbolView name="ellipsis" size={20} weight="semibold" tintColor={paper.ink} style={{ transform: [{ rotate: '90deg' }] }} />
              </Pressable>
            </View>
            {/* rest and note chips */}
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Chip
                icon="timer"
                label={`Rest ${fmtDuration(we.rest_sec ?? we.exercise.rest_sec ?? DEFAULT_REST_SEC)}`}
                onPress={() => pickRest(we.rest_sec ?? we.exercise.rest_sec ?? DEFAULT_REST_SEC, (sec) => setWorkoutExerciseRest(db, we.id, sec).then(reload))}
              />
              <Chip
                icon="square.and.pencil"
                label="Note"
                onPress={() => Alert.prompt(`Note · ${we.exercise.name}`, undefined, (n) => setWorkoutExerciseNote(db, we.id, n.trim() || null).then(reload), 'plain-text', we.notes ?? '')}
              />
            </View>
            {we.notes ? <Text style={{ ...type.small, color: paper.ink }}>{we.notes}</Text> : null}
            <SetHeader kind={we.exercise.kind} live rpe={showRpe} />
            {we.sets.map((s, i) => (
              <SetRow
                key={s.id}
                kind={we.exercise.kind}
                set={s}
                label={setLabel(we.sets, i)}
                previous={previousText(we.exercise.kind, prevOf(we, i))}
                prevSet={prevOf(we, i)}
                done={!!s.done}
                onChange={(v) => updateSet(db, s.id, v).then(reload)}
                onToggleDone={(typed) => toggle(we, s, i, typed)}
                onPickType={() => pickType((t) => updateSet(db, s.id, { type: t }).then(reload))}
                rpe={showRpe}
                onDelete={() => deleteSet(db, s.id).then(reload)}
              />
            ))}
            <Pressable
              onPress={() => addSet(db, we.id).then(reload)}
              accessibilityRole="button"
              style={({ pressed }) => ({ ...keys.light, height: 44, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', marginTop: space.xs, transform: [{ translateY: pressed ? 2 : 0 }] })}
            >
              <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>+ Add set</Text>
            </Pressable>
          </View>
        ))}

        <View style={{ marginHorizontal: space.l, marginTop: space.xl, gap: space.m }}>
          <Pressable
            onPress={async () => {
              const ids = await pickExercises();
              if (ids.length) await addExercises(db, data.workout.id, ids);
              reload();
            }}
            accessibilityRole="button"
            style={({ pressed }) => ({
              borderRadius: radius.m,
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: paper.mute,
              minHeight: 52,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>+ Add exercises</Text>
          </Pressable>
          <Pressable onPress={discard} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: space.m }}>
            <Text style={{ ...type.caps, color: colors.danger }}>Discard workout</Text>
          </Pressable>
        </View>
      </ScrollView>
      <KeypadDone />

      {/* the muscle map, large: a page sheet, closed by its key or a swipe down */}
      <Modal visible={bigMap} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setBigMap(false)}>
        <View style={{ flex: 1, backgroundColor: paper.body, padding: space.l, gap: space.l }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text accessibilityRole="header" style={type.section}>
              Muscles worked
            </Text>
            <HeaderButton icon="xmark" label="Close" onPress={() => setBigMap(false)} />
          </View>
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <MuscleMap load={muscleLoad} scale={0.55} legend />
          </View>
        </View>
      </Modal>

      {/* rest timer: docked at the bottom while resting, separate from the elapsed time */}
      {restLeft ? (
        <Animated.View
          entering={FadeInDown.duration(220)}
          exiting={FadeOutDown.duration(180)}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: paper.black,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            overflow: 'hidden',
            paddingBottom: insets.bottom + space.s,
          }}
        >
          <View style={{ height: 4, backgroundColor: paper.displayTrack }}>
            <View style={{ height: 4, width: `${Math.min(100, (restLeft / Math.max(restTotal ?? restLeft, restLeft)) * 100)}%`, backgroundColor: orange.base }} />
          </View>
          <Text style={{ fontFamily: font.caps, fontSize: 12, letterSpacing: 1.6, color: paper.displayMute, textAlign: 'center', marginTop: space.m }}>REST</Text>
          <Text accessibilityLabel={`Rest, ${restLeft} seconds left`} accessibilityLiveRegion="polite" style={{ fontFamily: font.dot, fontSize: 56, lineHeight: 64, color: orange.top, textAlign: 'center' }}>
            {fmtDuration(restLeft)}
          </Text>
          <View style={{ flexDirection: 'row', gap: space.s, marginHorizontal: space.l, marginTop: space.xs }}>
            {[
              { label: '−15', d: -15 },
              { label: '+15', d: 15 },
              { label: 'Skip', d: null },
            ].map((b) => (
              <Pressable
                key={b.label}
                onPress={() => changeRest(b.d)}
                accessibilityRole="button"
                accessibilityLabel={b.d == null ? 'Skip rest' : `${b.d > 0 ? 'Add' : 'Remove'} 15 seconds`}
                style={({ pressed }) => ({
                  ...(b.d == null ? keys.orange : keys.black),
                  flex: 1,
                  height: 44,
                  borderRadius: radius.s,
                  alignItems: 'center',
                  justifyContent: 'center',
                  transform: [{ translateY: pressed ? 2 : 0 }],
                })}
              >
                <Text style={{ fontFamily: font.capsBold, fontSize: 15, color: keyText[b.d == null ? 'orange' : 'black'].title }}>{b.label}</Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      ) : null}

      {/* left: the ticks that log a set are at the right edge. Above the rest timer while it runs. */}
      <JarvisKey here={{ screen: 'live workout' }} side="left" bottom={restLeft ? REST_DOCK + space.m : space.l} />

      {/* live PR banner */}
      {pr ? (
        <Animated.View entering={FadeInUp.duration(220)} exiting={FadeOutUp.duration(180)} pointerEvents="none" style={{ position: 'absolute', top: insets.top + 60, left: space.l, right: space.l }}>
          <Glass
            accessibilityLiveRegion="polite"
            style={{ borderRadius: radius.xl, padding: space.m, paddingHorizontal: space.l, flexDirection: 'row', alignItems: 'center', gap: space.m, borderColor: orange.base, borderWidth: 1.5 }}
          >
            <Led on size={10} />
            <View style={{ flex: 1 }}>
              <Text style={{ ...type.caps, color: orange.bottom }}>New PR · {pr.exercise}</Text>
              <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>{pr.what.join(' · ')}</Text>
            </View>
          </Glass>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** A small light key with an icon, for the per-exercise rest and note. */
function Chip({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({ ...keys.light, flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: space.m, borderRadius: radius.s, transform: [{ translateY: pressed ? 2 : 0 }] })}
    >
      <SymbolView name={icon} size={15} weight="medium" tintColor={paper.ink} />
      <Text style={{ fontFamily: font.medium, fontSize: 14, color: paper.ink }}>{label}</Text>
    </Pressable>
  );
}
