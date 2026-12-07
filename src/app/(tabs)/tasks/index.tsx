import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { SectionList, Text, View } from 'react-native';
import { HeaderButton } from '@/components/header-button';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { TaskRow } from '@/components/task-row';
import { addDays, ymd } from '@/lib/dates';
import { paper, space, type } from '@/lib/theme';
import { onDeleteCommitted, useUndo } from '@/lib/undo';
import { taskKey } from '@/lib/use-day-data';
import { openTasks, recentDone, type Task } from '@/tasks';

type Section = { title: string; data: Task[] };

export default function Tasks() {
  const db = useSQLiteContext();
  const [all, setSections] = useState<Section[] | null>(null);
  const { hidden } = useUndo();
  const sections = all?.map((s) => ({ ...s, data: s.data.filter((t) => !hidden.has(taskKey(t))) })).filter((s) => s.data.length) ?? null;

  const reload = useCallback(async () => {
    const [open, done] = await Promise.all([openTasks(db), recentDone(db, ymd(new Date()))]);
    const today = ymd(new Date());
    const week = ymd(addDays(new Date(), 7));
    const by = (f: (t: Task) => boolean): Task[] => open.filter(f);
    setSections(
      [
        { title: 'Overdue', data: by((t) => t.due != null && t.due < today) },
        { title: 'Today', data: by((t) => t.due === today) },
        { title: 'Next 7 days', data: by((t) => t.due != null && t.due > today && t.due <= week) },
        { title: 'Later', data: by((t) => t.due != null && t.due > week) },
        { title: 'Inbox', data: by((t) => t.due == null) },
        { title: 'Done', data: done },
      ].filter((s) => s.data.length),
    );
  }, [db]);

  // a delete really happened (undo window over): reload
  useEffect(() => onDeleteCommitted(reload), [reload]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const left = sections?.filter((s) => s.title !== 'Done').reduce((n, s) => n + s.data.length, 0) ?? 0;
  return (
    <SectionList
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: paper.body }}
      contentContainerStyle={{ paddingBottom: 120 }}
      sections={sections ?? []}
      keyExtractor={(t) => String(t.id)}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={
        <PaperTitle
          title="Tasks"
          left={sections ? (left ? `${left} open` : 'Nothing open') : undefined}
          actions={<HeaderButton icon="plus" label="New task" filled onPress={() => router.push('/task')} />}
        />
      }
      renderSectionHeader={({ section }) => <SectionHead title={section.title} meta={`${section.data.length}`} />}
      renderItem={({ item, section }) => <TaskRow task={item} onChanged={reload} showDate={section.title !== 'Today'} />}
      ListEmptyComponent={
        sections ? (
          <View style={{ padding: space.l, gap: space.s }}>
            <Text style={type.section}>All clear</Text>
            <Text style={type.small}>Tap + to add a task. Tasks without a date wait in the Inbox.</Text>
          </View>
        ) : undefined
      }
    />
  );
}
