import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { PickerRow, Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { getFood, getLog, logFood, updateLog, type Food, type FoodLog } from '@/food';
import { fmtShortDay, fromYmd, ymd } from '@/lib/dates';
import { fmtG, MEALS, scale, type Nutrients } from '@/lib/nutrition';
import { font, keys, keyText, paper, radius, space, type } from '@/lib/theme';

/**
 * How much: grams or servings, with live nutrition. New entry (foodId + date + meal) → Log or Plan;
 * existing entry (logId) → Save, or Eaten for a planned one.
 */
export default function FoodPortion() {
  const db = useSQLiteContext();
  const p = useLocalSearchParams<{ foodId?: string; logId?: string; date?: string; meal?: string }>();
  const [food, setFood] = useState<Food | null>(null);
  const [log, setLog] = useState<FoodLog | null>(null);
  const [unit, setUnit] = useState<'g' | 'serving'>('g');
  const [amount, setAmount] = useState('');
  const [meal, setMeal] = useState(p.meal ?? 'snacks');

  useEffect(() => {
    (async () => {
      if (p.logId) {
        const l = await getLog(db, Number(p.logId));
        if (!l) return;
        setLog(l);
        setMeal(l.meal);
        setAmount(l.grams != null ? fmtG(l.grams) : '');
        if (l.food_id) setFood(await getFood(db, l.food_id));
        return;
      }
      const f = await getFood(db, Number(p.foodId));
      setFood(f);
      if (f?.serving_g) {
        setUnit('serving');
        setAmount('1');
      } else setAmount('100');
    })();
  }, [db, p.logId, p.foodId]);

  const servingG = food?.serving_g ?? null;
  const n = Number(amount.replace(',', '.'));
  const grams = Number.isFinite(n) && n > 0 ? (unit === 'serving' && servingG ? n * servingG : n) : null;
  const quick = log != null && log.grams == null;
  // an existing entry scales from its own snapshot, so the preview matches what Save writes
  const values: Nutrients | null = quick ? log : grams == null ? null : log?.grams ? scale(log, (grams / log.grams) * 100) : food ? scale(food, grams) : null;
  const date = log?.date ?? p.date ?? ymd(new Date());
  const name = log?.name ?? (food ? (food.brand ? `${food.name} · ${food.brand}` : food.name) : '');

  const done = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.dismissAll();
  };
  const add = async (planned: boolean) => {
    if (!food || grams == null) return;
    await logFood(db, food, grams, date, meal, planned);
    done();
  };
  const save = async (eaten: boolean) => {
    if (!log || (!quick && grams == null)) return;
    await updateLog(db, log, quick ? null : grams, meal, eaten);
    done();
  };

  const bigKey = (label: string, tone: 'orange' | 'light', onPress: () => void) => (
    <Pressable
      onPress={onPress}
      disabled={!values}
      accessibilityRole="button"
      style={({ pressed }) => ({ ...keys[tone], flex: 1, minHeight: 52, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', opacity: values ? 1 : 0.5, transform: [{ translateY: pressed ? 2 : 0 }] })}
    >
      <Text style={{ fontFamily: font.title, fontSize: 16, color: keyText[tone].title }}>{label}</Text>
    </Pressable>
  );

  const stat = (label: string, v: number | null | undefined, unitLabel = 'g') => (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={type.caps}>{label}</Text>
      <Text style={{ fontFamily: font.capsBold, fontSize: 18, color: paper.ink }}>{v == null ? '–' : `${fmtG(v)} ${unitLabel}`}</Text>
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: log ? (log.planned ? 'Planned' : 'Edit portion') : 'Portion',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: log && !log.planned ? () => <HeaderButton label="Save" filled onPress={() => save(false)} /> : undefined,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.xl, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 4 }}>
          <Text style={{ fontFamily: font.title, fontSize: 24, color: paper.ink }}>{name}</Text>
          <Text style={type.caps}>
            {fmtShortDay(fromYmd(date))}
            {food ? ` · ${Math.round(food.kcal)} kcal per 100 g` : ''}
          </Text>
        </View>

        <Section>
          {!quick ? (
            <Row label="Amount">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  autoFocus={!log}
                  selectTextOnFocus
                  accessibilityLabel={unit === 'g' ? 'Amount in grams' : 'Number of servings'}
                  style={{ minWidth: 72, textAlign: 'right', fontFamily: font.capsBold, fontSize: 20, color: paper.ink, paddingVertical: 6 }}
                />
                {servingG ? (
                  <Pressable
                    onPress={() => {
                      // keep the same grams when switching
                      if (grams != null) setAmount(unit === 'g' ? fmtG(grams / servingG) : fmtG(grams));
                      setUnit(unit === 'g' ? 'serving' : 'g');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Unit: ${unit === 'g' ? 'grams' : 'servings'}. Tap to switch`}
                    hitSlop={{ top: 6, bottom: 6 }}
                    style={{ ...keys.light, borderRadius: radius.s, paddingHorizontal: space.s, height: 32, justifyContent: 'center' }}
                  >
                    <Text style={{ ...type.caps, color: paper.ink }}>{unit === 'g' ? 'g' : `× ${fmtG(servingG)} g`}</Text>
                  </Pressable>
                ) : (
                  <Text style={type.caps}>g</Text>
                )}
              </View>
            </Row>
          ) : null}
          <PickerRow label="Meal" value={meal} options={MEALS.map((m) => ({ label: m.label, value: m.id as string }))} onChange={setMeal} last />
        </Section>
        {servingG && food?.serving_label ? <Text style={{ ...type.small, marginTop: -space.l }}>1 serving = {food.serving_label}</Text> : null}

        <View style={{ gap: space.m }}>
          <Text style={{ fontFamily: font.dot, fontSize: 48, lineHeight: 54, color: paper.ink, paddingRight: 6 }}>
            {values ? Math.round(values.kcal) : '–'}
            <Text style={{ ...type.caps, fontSize: 13 }}> kcal</Text>
          </Text>
          <View style={{ flexDirection: 'row', gap: space.m }}>
            {stat('Protein', values?.protein)}
            {stat('Carbs', values?.carbs)}
            {stat('Fat', values?.fat)}
          </View>
          <View style={{ flexDirection: 'row', gap: space.m }}>
            {stat('Fibre', values?.fibre)}
            {stat('Sugar', values?.sugar)}
            {stat('Salt', values?.salt)}
          </View>
        </View>

        {!log ? (
          <View style={{ flexDirection: 'row', gap: space.m }}>
            {bigKey('Plan for later', 'light', () => add(true))}
            {bigKey('Log', 'orange', () => add(false))}
          </View>
        ) : log.planned ? (
          <View style={{ flexDirection: 'row', gap: space.m }}>
            {bigKey('Keep planned', 'light', () => save(false))}
            {bigKey('Eaten', 'orange', () => save(true))}
          </View>
        ) : null}
        {!log ? <Text style={type.small}>Planned foods show on Today at the meal’s time and count once you confirm them.</Text> : null}
      </ScrollView>
    </>
  );
}
