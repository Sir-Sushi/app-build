import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text } from 'react-native';
import { AUTO_TAG, ROUTINE_TAG } from '@/calendar';
import { PickerRow, Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { createGymEvent, deleteGymEvent, getGymEvent, updateGymEvent, type GymEvent } from '@/gym-events';
import { addMinutes } from '@/lib/dates';
import { colors, space } from '@/lib/theme';
import { runScheduler } from '@/scheduler';

const LENGTHS = [30, 45, 60, 75, 90, 105, 120, 150, 180];

/** Plan a routine (`routineId`, `name`, `start`) or change a planned session (`id`): its day, start and length. */
export default function GymSession() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ id?: string; routineId?: string; name?: string; start?: string }>();
  const [session, setSession] = useState<GymEvent | null>(null);
  const [start, setStart] = useState(() => (params.start ? new Date(params.start) : new Date()));
  const [minutes, setMinutes] = useState(75);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    getGymEvent(db, params.id).then((e) => {
      if (!e) return router.back(); // replaced by the scheduler meanwhile
      setSession(e);
      setStart(new Date(e.startDate));
      setMinutes(Math.round((new Date(e.endDate).getTime() - new Date(e.startDate).getTime()) / 60000));
    });
  }, [db, params.id]);

  const save = async () => {
    if (saving || (params.id && !session)) return;
    setSaving(true);
    try {
      const end = addMinutes(start, minutes);
      // without the scheduler's tag it stays where you put it
      if (session) await updateGymEvent(db, session.id, start, end, session.notes.replace(AUTO_TAG, '').trim());
      else await createGymEvent(db, params.name ?? 'Workout', start, end, `${ROUTINE_TAG}${params.routineId}`);
      runScheduler(db); // tasks and meals make room
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', String(e));
    }
  };

  const remove = () =>
    Alert.alert('Delete session?', session?.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => session && deleteGymEvent(db, session.id).then(() => router.back()) },
    ]);

  const lengths = [...new Set([...LENGTHS, minutes])].sort((a, b) => a - b); // a dragged session can have any length
  return (
    <>
      <Stack.Screen
        options={{
          title: session?.title ?? params.name ?? '',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label={saving ? 'Saving…' : 'Save'} onPress={save} />,
        }}
      />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: space.l, gap: space.xl }}>
        <Section title="When">
          <Row label="Day">
            <DateTimePicker
              value={start}
              mode="date"
              display="compact"
              onChange={(_, d) => d && setStart((s) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), s.getHours(), s.getMinutes()))}
            />
          </Row>
          <Row label="Start">
            <DateTimePicker
              value={start}
              mode="time"
              display="compact"
              onChange={(_, d) => d && setStart((s) => new Date(s.getFullYear(), s.getMonth(), s.getDate(), d.getHours(), d.getMinutes()))}
            />
          </Row>
          <PickerRow label="Length" value={minutes} options={lengths.map((m) => ({ value: m, label: `${m} min` }))} onChange={setMinutes} last />
        </Section>
        {session ? (
          <Section>
            <Pressable onPress={remove} style={{ padding: space.l }} accessibilityRole="button">
              <Text style={{ fontSize: 17, color: colors.danger, textAlign: 'center' }}>Delete session</Text>
            </Pressable>
          </Section>
        ) : null}
      </ScrollView>
    </>
  );
}
