import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { getEventCalendars, getHiddenCalendars, setHiddenCalendars } from '@/calendar';
import { Row, Section, SwitchRow } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { colors, space } from '@/lib/theme';

type Cal = Awaited<ReturnType<typeof getEventCalendars>>[number];

/** Show/hide calendars (iCloud, Google, Planner, ...). Grouped by account. */
export default function Calendars() {
  const db = useSQLiteContext();
  const [cals, setCals] = useState<Cal[] | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getEventCalendars(), getHiddenCalendars(db)])
      .then(([c, h]) => {
        setCals(c);
        setHidden(h);
      })
      .catch((e) => setError(`${String(e)}\n\nAllow calendar access in Settings → Apps → AIO Planner.`));
  }, [db]);

  const toggle = (id: string, show: boolean) => {
    const next = show ? hidden.filter((h) => h !== id) : [...hidden, id];
    setHidden(next);
    setHiddenCalendars(db, next);
  };

  const groups = new Map<string, Cal[]>();
  cals?.forEach((c) => groups.set(c.source.name, [...(groups.get(c.source.name) ?? []), c]));

  return (
    <>
      <Stack.Screen options={{ headerRight: () => <HeaderButton label="Done" onPress={() => router.back()} /> }} />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: space.l, gap: space.xl }}>
        {error ? <Text selectable style={{ color: colors.danger }}>{error}</Text> : null}
        <Section title="School">
          <Pressable accessibilityRole="button" onPress={() => router.push('/webuntis')}>
            <Row label="WebUntis" last>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <Text style={{ fontSize: 16, color: colors.secondaryLabel }}>Timetable + homework</Text>
                <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.tertiaryLabel} />
              </View>
            </Row>
          </Pressable>
        </Section>
        <Section title="Mail">
          <Pressable accessibilityRole="button" onPress={() => router.push('/gmail')}>
            <Row label="Gmail" last>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <Text style={{ fontSize: 16, color: colors.secondaryLabel }}>Important mail</Text>
                <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.tertiaryLabel} />
              </View>
            </Row>
          </Pressable>
        </Section>
        {[...groups].map(([source, list]) => (
          <Section key={source} title={source}>
            {list.map((c, i) => (
              <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.color ?? '#8E8E93', marginLeft: space.l }} />
                <View style={{ flex: 1 }}>
                  <SwitchRow label={c.title} value={!hidden.includes(c.id)} onChange={(v) => toggle(c.id, v)} last={i === list.length - 1} />
                </View>
              </View>
            ))}
          </Section>
        ))}
        <Text style={{ fontSize: 13, color: colors.secondaryLabel, paddingHorizontal: space.l }}>
          Google calendars appear here after adding your Google account in iOS Settings → Apps → Calendar → Calendar Accounts.
        </Text>
      </ScrollView>
    </>
  );
}
