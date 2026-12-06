import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { dayLogs, deleteLog, updateLog, type FoodLog } from '@/food';
import { fmtG, mealLabel } from '@/lib/nutrition';
import { font, paper, space, type } from '@/lib/theme';

/** A planned meal was eaten: adjust each portion (0 = skipped), then Eaten moves it into the diary. */
export default function FoodConfirm() {
  const db = useSQLiteContext();
  const { date, meal } = useLocalSearchParams<{ date: string; meal: string }>();
  const [items, setItems] = useState<FoodLog[]>([]);
  const [grams, setGrams] = useState<Record<number, string>>({});

  useEffect(() => {
    dayLogs(db, date).then((l) => {
      const planned = l.filter((x) => x.meal === meal && x.planned);
      setItems(planned);
      setGrams(Object.fromEntries(planned.map((x) => [x.id, x.grams != null ? fmtG(x.grams) : ''])));
    });
  }, [db, date, meal]);

  const eaten = async () => {
    for (const it of items) {
      const g = Number((grams[it.id] ?? '').replace(',', '.'));
      if (it.grams != null && (!Number.isFinite(g) || g <= 0)) await deleteLog(db, it.id); // 0 or empty = didn't eat it
      else await updateLog(db, it, it.grams != null ? g : null, it.meal, true);
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: `${mealLabel(meal)} eaten?`,
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label="Eaten" filled onPress={eaten} />,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.l, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <Text style={type.small}>Change what you really ate. Set 0 for anything you skipped.</Text>
        <Section>
          {items.map((it, i) => (
            <Row key={it.id} label={it.name} last={i === items.length - 1}>
              {it.grams != null ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TextInput
                    value={grams[it.id]}
                    onChangeText={(s) => setGrams((g) => ({ ...g, [it.id]: s }))}
                    keyboardType="decimal-pad"
                    selectTextOnFocus
                    accessibilityLabel={`${it.name} in grams`}
                    style={{ minWidth: 60, textAlign: 'right', fontFamily: font.capsBold, fontSize: 17, color: paper.ink, paddingVertical: 8 }}
                  />
                  <Text style={type.caps}>g</Text>
                </View>
              ) : (
                <Text style={type.caps}>{Math.round(it.kcal)} kcal</Text>
              )}
            </Row>
          ))}
        </Section>
        {!items.length ? <Text style={type.small}>Nothing planned here any more.</Text> : null}
      </ScrollView>
    </>
  );
}
