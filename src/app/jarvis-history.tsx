import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { clearMessages, messages, type Message } from '@/assistant/store';
import { HeaderButton } from '@/components/header-button';
import { fmtShortDay, fmtTime, ymd } from '@/lib/dates';
import { orange, paper, space, type } from '@/lib/theme';

/** Everything said, newest first. A message that went to Google opens to the exact text that was sent. */
export default function JarvisHistory() {
  const db = useSQLiteContext();
  const [list, setList] = useState<Message[] | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  const load = useCallback(() => messages(db, 200).then((m) => setList(m.reverse())), [db]);
  useEffect(() => {
    load();
  }, [load]);

  const clear = () =>
    Alert.alert('Clear the conversation?', 'It is deleted from this phone, including the copies of what was sent. This can’t be undone.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearMessages(db).then(load) },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (list?.length ? <HeaderButton label="Clear" onPress={clear} /> : null),
          headerRight: () => <HeaderButton label="Done" filled onPress={() => router.back()} />,
        }}
      />
      <FlatList
        data={list ?? []}
        keyExtractor={(m) => String(m.id)}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: paper.body }}
        contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: space.xxl }}
        ListEmptyComponent={
          list ? (
            <View style={{ paddingTop: space.xl, gap: space.s }}>
              <Text style={type.section}>Nothing said yet</Text>
              <Text style={type.small}>Questions, answers and briefings are kept here, on this phone only.</Text>
            </View>
          ) : undefined
        }
        renderItem={({ item: m }) => {
          const at = new Date(m.at);
          const open = opened === m.id;
          return (
            <Pressable
              onPress={() => setOpened(open ? null : m.id)}
              disabled={!m.sent}
              accessibilityRole={m.sent ? 'button' : 'text'}
              accessibilityState={m.sent ? { expanded: open } : undefined}
              style={{ paddingVertical: space.m, gap: space.xs, borderBottomWidth: 1, borderBottomColor: paper.hair }}
            >
              <Text style={type.caps}>{[m.role === 'user' ? 'You' : m.kind === 'chat' ? 'Jarvis' : `${m.kind} briefing`, ymd(at) === ymd(new Date()) ? null : fmtShortDay(at), fmtTime(at)].filter(Boolean).join(' · ')}</Text>
              <Text selectable style={m.role === 'user' ? type.item : type.body}>
                {m.text}
              </Text>
              {m.sent ? <Text style={{ ...type.small, color: orange.edge }}>{open ? 'Hide what was sent' : 'See what was sent to Google'}</Text> : null}
              {open ? (
                <Text selectable style={type.small}>
                  {m.sent}
                </Text>
              ) : null}
            </Pressable>
          );
        }}
      />
    </>
  );
}
