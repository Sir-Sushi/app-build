import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { SwipeRow } from '@/components/swipe-row';
import { BODY_KINDS, bodyLogs, deleteBodyLog, latestBody, logBody, type BodyLog } from '@/gym';
import { fmtShortDay, fromYmd, ymd } from '@/lib/dates';
import { fmtKg } from '@/lib/lifting';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

/** Body weight, body fat and measurements: latest of each, and a chart + history for the selected one. */
export default function Body() {
  const db = useSQLiteContext();
  const [kind, setKind] = useState<string>('weight');
  const [latest, setLatest] = useState<Record<string, BodyLog>>({});
  const [history, setHistory] = useState<BodyLog[]>([]);

  const reload = useCallback(async () => {
    const [l, h] = await Promise.all([latestBody(db), bodyLogs(db, kind)]);
    setLatest(Object.fromEntries(l.map((x) => [x.kind, x])));
    setHistory(h);
  }, [db, kind]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const meta = BODY_KINDS.find((k) => k.kind === kind)!;
  const log = () =>
    Alert.prompt(
      `${meta.label} today`,
      `In ${meta.unit}`,
      async (text) => {
        const v = Number(String(text).replace(',', '.'));
        if (!text?.trim() || !Number.isFinite(v) || v <= 0) return;
        await logBody(db, kind, ymd(new Date()), v);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        reload();
      },
      'plain-text',
      latest[kind] ? fmtKg(latest[kind].value) : '',
      'decimal-pad',
    );

  const chart = history.slice(0, 14).reverse();
  const lo = Math.min(...chart.map((c) => c.value));
  const hi = Math.max(...chart.map((c) => c.value));
  const change = history.length > 1 ? history[0].value - history[history.length - 1].value : 0;

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: 80 }}>
        <PaperTitle
          title="Body"
          left={latest.weight ? `${fmtKg(latest.weight.value)} kg, ${fmtShortDay(fromYmd(latest.weight.date))}` : 'Nothing logged yet'}
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, padding: space.l }}>
          {BODY_KINDS.map((k) => {
            const on = k.kind === kind;
            const l = latest[k.kind];
            return (
              <Pressable
                key={k.kind}
                onPress={() => setKind(k.kind)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                style={{ ...(on ? keys.black : keys.light), width: '48%', flexGrow: 1, borderRadius: radius.m, padding: space.m, gap: 2 }}
              >
                <Text style={{ ...type.caps, color: on ? keyText.black.sub : paper.mute }}>{k.label}</Text>
                <Text style={{ fontFamily: font.capsBold, fontSize: 20, color: on ? keyText.black.title : paper.ink }}>{l ? `${fmtKg(l.value)} ${k.unit}` : '–'}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ paddingHorizontal: space.l }}>
          <Pressable onPress={log} accessibilityRole="button" style={({ pressed }) => ({ ...keys.orange, minHeight: 52, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}>
            <Text style={{ fontFamily: font.title, fontSize: 16, color: keyText.orange.title }}>Log {meta.label.toLowerCase()}</Text>
          </Pressable>
        </View>

        {chart.length > 1 ? (
          <>
            <SectionHead title="Trend" meta={`${change > 0 ? '+' : ''}${fmtKg(change)} ${meta.unit} over ${history.length} entries`} />
            <View accessible accessibilityLabel={`${meta.label} trend, latest ${fmtKg(chart[chart.length - 1].value)} ${meta.unit}`} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 140, paddingHorizontal: space.l }}>
              {chart.map((c, i) => {
                const h = hi > lo ? 20 + ((c.value - lo) / (hi - lo)) * 80 : 60; // bars start at 20 px so small changes stay visible
                return (
                  <View key={c.id} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                    <Text style={{ ...type.caps, fontSize: 11, letterSpacing: 0 }}>{fmtKg(c.value)}</Text>
                    <View style={{ width: '100%', height: h, borderRadius: 4, backgroundColor: i === chart.length - 1 ? orange.base : paper.ink }} />
                    <Text style={{ ...type.caps, fontSize: 11, letterSpacing: 0 }}>{`${fromYmd(c.date).getDate()}.${fromYmd(c.date).getMonth() + 1}`}</Text>
                  </View>
                );
              })}
            </View>
          </>
        ) : null}

        <SectionHead title="History" meta={history.length ? 'swipe left to delete' : 'none yet'} />
        {history.map((h) => (
          <View key={h.id} style={{ marginHorizontal: space.l, marginBottom: 4 }}>
            <SwipeRow onSwipeLeft={() => deleteBodyLog(db, h.id).then(reload)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, paddingHorizontal: space.s, backgroundColor: paper.body }}>
                <Text style={type.body}>{fmtShortDay(fromYmd(h.date))}</Text>
                <Text style={{ fontFamily: font.capsBold, fontSize: 16, color: paper.ink }}>
                  {fmtKg(h.value)} {meta.unit}
                </Text>
              </View>
            </SwipeRow>
          </View>
        ))}
      </ScrollView>
    </>
  );
}
