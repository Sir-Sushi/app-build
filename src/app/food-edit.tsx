import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { PickerRow, Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { getFood, quickAdd, saveCustomFood } from '@/food';
import { ymd } from '@/lib/dates';
import { fmtG, mealLabel, scale } from '@/lib/nutrition';
import { font, paper, space, type } from '@/lib/theme';

type Key = 'kcal' | 'protein' | 'carbs' | 'fat' | 'fibre' | 'sugar' | 'salt';
const FIELDS: { key: Key; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fibre', label: 'Fibre', unit: 'g' },
  { key: 'sugar', label: 'Sugar', unit: 'g' },
  { key: 'salt', label: 'Salt', unit: 'g' },
];
const num = (s: string | undefined) => {
  const v = Number((s ?? '').replace(',', '.'));
  return s?.trim() && Number.isFinite(v) && v >= 0 ? v : null;
};

/** mode=quick: just calories/macros into a meal. mode=food: a custom food from its label (per 100 g or per serving), then pick the portion. */
export default function FoodEdit() {
  const db = useSQLiteContext();
  const p = useLocalSearchParams<{ mode?: string; id?: string; barcode?: string; date?: string; meal?: string }>();
  const quick = p.mode === 'quick';
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [per, setPer] = useState<'100g' | 'serving'>('100g');
  const [servingG, setServingG] = useState('');
  const [v, setV] = useState<Partial<Record<Key, string>>>({});

  useEffect(() => {
    if (!p.id) return;
    getFood(db, Number(p.id)).then((f) => {
      if (!f) return;
      setName(f.name);
      setBrand(f.brand ?? '');
      setServingG(f.serving_g ? fmtG(f.serving_g) : '');
      setV(Object.fromEntries(FIELDS.map(({ key }) => [key, f[key] == null ? '' : fmtG(f[key]!)])));
    });
  }, [db, p.id]);

  const fields = quick ? FIELDS.slice(0, 4) : FIELDS;
  const save = async () => {
    const kcal = num(v.kcal);
    if (kcal == null) return Alert.alert('Calories missing', 'Enter at least the calories.');
    const n = { kcal, protein: num(v.protein) ?? 0, carbs: num(v.carbs) ?? 0, fat: num(v.fat) ?? 0, fibre: num(v.fibre), sugar: num(v.sugar), salt: num(v.salt) };
    if (quick) {
      await quickAdd(db, p.date ?? ymd(new Date()), p.meal ?? 'snacks', name.trim() || 'Quick add', n);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return router.dismissAll();
    }
    if (!name.trim()) return Alert.alert('Name missing', 'Give the food a name.');
    const sg = num(servingG);
    if (per === 'serving' && !sg) return Alert.alert('Serving size missing', 'How many grams is one serving?');
    const per100 = per === 'serving' ? scale(n, 10000 / sg!) : n; // label per serving → per 100 g
    const id = await saveCustomFood(db, { id: p.id ? Number(p.id) : undefined, name: name.trim(), brand: brand.trim() || null, barcode: p.barcode ?? null, serving_g: sg, ...per100 });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (p.date && p.meal) router.replace({ pathname: '/food-portion', params: { foodId: id, date: p.date, meal: p.meal } });
    else router.back();
  };

  const input = (value: string, set: (s: string) => void, label: string, unit: string, last?: boolean) => (
    <Row key={label} label={label} last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TextInput
          value={value}
          onChangeText={set}
          keyboardType="decimal-pad"
          placeholder="–"
          placeholderTextColor={paper.faint}
          accessibilityLabel={`${label} in ${unit}`}
          style={{ minWidth: 72, textAlign: 'right', fontFamily: font.capsBold, fontSize: 17, color: paper.ink, paddingVertical: 8 }}
        />
        <Text style={type.caps}>{unit}</Text>
      </View>
    </Row>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: quick ? `Quick add · ${mealLabel(p.meal ?? 'snacks')}` : p.id ? 'Edit food' : 'New food',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label={quick ? 'Log' : 'Save'} filled onPress={save} />,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.xl, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <Section>
          <Row label="Name" last={quick}>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={quick ? 'Quick add' : 'e.g. Mum’s lasagne'}
              placeholderTextColor={paper.faint}
              accessibilityLabel="Name"
              style={{ flex: 1, marginLeft: space.l, textAlign: 'right', fontFamily: font.medium, fontSize: 16, color: paper.ink, paddingVertical: 8 }}
            />
          </Row>
          {!quick ? (
            <>
              <Row label="Brand">
                <TextInput value={brand} onChangeText={setBrand} placeholder="optional" placeholderTextColor={paper.faint} accessibilityLabel="Brand" style={{ flex: 1, marginLeft: space.l, textAlign: 'right', fontFamily: font.medium, fontSize: 16, color: paper.ink, paddingVertical: 8 }} />
              </Row>
              {input(servingG, setServingG, 'One serving', 'g')}
              <PickerRow label="Label values per" value={per} options={[{ label: '100 g', value: '100g' }, { label: 'Serving', value: 'serving' }]} onChange={setPer} last />
            </>
          ) : null}
        </Section>
        {p.barcode ? <Text style={{ ...type.small, marginTop: -space.l }}>Barcode {p.barcode} is not in Open Food Facts; this food is saved with it, so the next scan finds it.</Text> : null}
        <Section title={quick ? 'What you ate' : per === 'serving' ? 'Per serving' : 'Per 100 g'}>
          {fields.map((f, i) => input(v[f.key] ?? '', (s) => setV((o) => ({ ...o, [f.key]: s })), f.label, f.unit, i === fields.length - 1))}
        </Section>
      </ScrollView>
    </>
  );
}
