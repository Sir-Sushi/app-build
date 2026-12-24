import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput } from 'react-native';
import { PickerRow, Row, Section, SwitchRow } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { fromYmd, ymd } from '@/lib/dates';
import { REPEAT_LABELS, REPEATS, type Repeat } from '@/lib/repeat';
import { colors, space } from '@/lib/theme';
import { deleteTask, getTask, saveTask, type Task } from '@/tasks';
import { runScheduler } from '@/scheduler';

const DURATIONS = [15, 30, 45, 60, 90, 120, 180].map((m) => ({ value: m, label: m < 60 ? `${m} min` : `${m / 60} h` }));
const REMINDERS = [
  { value: -1, label: 'None' },
  { value: 0, label: 'At start (09:00 if no time)' },
  { value: 5, label: '5 min before' },
  { value: 15, label: '15 min before' },
  { value: 30, label: '30 min before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
];

/** Create (no id) or edit a task. `start` (ISO) prefills a time block, `due` (YYYY-MM-DD) a date. */
export default function TaskEditor() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ id?: string; start?: string; due?: string }>();
  const id = params.id ? Number(params.id) : undefined;
  const prefStart = params.start ? new Date(params.start) : null;

  const [task, setTask] = useState<Task | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [hasDate, setHasDate] = useState(!!(prefStart || params.due));
  const [date, setDate] = useState(prefStart ?? (params.due ? fromYmd(params.due) : new Date()));
  const [hasTime, setHasTime] = useState(!!prefStart);
  const [time, setTime] = useState(prefStart ?? new Date(new Date().setMinutes(0, 0, 0) + 3600000));
  const [duration, setDuration] = useState(30);
  const [repeat, setRepeat] = useState<Repeat>('none');
  const [remind, setRemind] = useState(prefStart ? 10 : -1);
  const [saving, setSaving] = useState(false);

  // Again on every return to the form: Jarvis may have moved the task meanwhile. Unchanged, your edits stay.
  const loaded = useRef('');
  useFocusEffect(useCallback(() => {
    if (!id) return;
    getTask(db, id).then((t) => {
      if (!t) return router.back();
      if (loaded.current === JSON.stringify(t)) return;
      loaded.current = JSON.stringify(t);
      setTask(t);
      setTitle(t.title);
      setNotes(t.notes ?? '');
      setHasDate(!!t.due);
      if (t.due) setDate(fromYmd(t.due));
      setHasTime(!!t.start);
      if (t.start) setTime(new Date(t.start));
      setDuration(t.duration_min);
      setRepeat(t.repeat);
      setRemind(t.remind_min ?? -1);
    });
  }, [db, id]));

  const save = async () => {
    if (!title.trim()) return Alert.alert('Add a title first');
    setSaving(true);
    let start: string | null = null;
    if (hasDate && hasTime) {
      const s = new Date(date);
      s.setHours(time.getHours(), time.getMinutes(), 0, 0);
      start = s.toISOString();
    }
    try {
      await saveTask(
        db,
        {
          title: title.trim(),
          notes: notes.trim() || null,
          due: hasDate ? ymd(date) : null,
          start,
          duration_min: duration,
          repeat: hasDate ? repeat : 'none',
          remind_min: hasDate && remind >= 0 ? remind : null,
        },
        id,
      );
      runScheduler(db); // a new or changed task may need a slot
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', String(e)); // form stays open, nothing is lost
    }
  };

  const remove = () =>
    Alert.alert('Delete task?', task?.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => task && deleteTask(db, task).then(() => router.back()) },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: id ? 'Edit task' : 'New task',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label={saving ? 'Saving…' : 'Save'} onPress={save} />,
        }}
      />
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space.l, gap: space.xl }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Section>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Title"
            autoFocus={!id}
            returnKeyType="done"
            onSubmitEditing={save}
            placeholderTextColor={colors.tertiaryLabel}
            accessibilityLabel="Title"
            style={{ fontSize: 17, color: colors.label, padding: space.l, borderBottomWidth: 1, borderBottomColor: colors.separator }}
          />
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Notes"
            multiline
            placeholderTextColor={colors.tertiaryLabel}
            accessibilityLabel="Notes"
            style={{ fontSize: 17, color: colors.label, padding: space.l, minHeight: 80 }}
          />
        </Section>

        <Section title="When">
          <SwitchRow label="Date" value={hasDate} onChange={setHasDate} last={!hasDate} />
          {hasDate ? (
            <>
              <Row label="Day">
                <DateTimePicker value={date} mode="date" display="compact" onChange={(_, d) => d && setDate(d)} />
              </Row>
              <SwitchRow label="Time block" value={hasTime} onChange={setHasTime} last={!hasTime} />
              {hasTime ? (
                <>
                  <Row label="Start">
                    <DateTimePicker value={time} mode="time" display="compact" onChange={(_, d) => d && setTime(d)} />
                  </Row>
                  <PickerRow label="Duration" value={duration} options={DURATIONS} onChange={setDuration} last />
                </>
              ) : null}
            </>
          ) : null}
        </Section>

        {hasDate ? (
          <Section>
            <PickerRow label="Repeat" value={repeat} options={REPEATS.map((r) => ({ value: r, label: REPEAT_LABELS[r] }))} onChange={setRepeat} />
            <PickerRow label="Reminder" value={remind} options={REMINDERS} onChange={setRemind} last />
          </Section>
        ) : (
          <Text style={{ fontSize: 13, color: colors.secondaryLabel, paddingHorizontal: space.l }}>Without a date the task goes to the Inbox.</Text>
        )}

        {id ? (
          <Section>
            <Pressable onPress={remove} style={{ padding: space.l }} accessibilityRole="button">
              <Text style={{ fontSize: 17, color: colors.danger, textAlign: 'center' }}>Delete task</Text>
            </Pressable>
          </Section>
        ) : null}
      </ScrollView>
    </>
  );
}
