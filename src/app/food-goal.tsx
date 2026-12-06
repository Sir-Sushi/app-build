import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { PickerRow, Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { getProfile, getWaterGoal, latestWeight, saveGoal, setWaterGoal } from '@/food';
import { logBody } from '@/gym';
import { ymd } from '@/lib/dates';
import { ACTIVITY, bmr, targetsFor, type Profile } from '@/lib/nutrition';
import { font, paper, space, type } from '@/lib/theme';

const RATES = [
  { label: 'Lean gain +0.25 kg/week', value: 0.25 },
  { label: 'Gain +0.5 kg/week', value: 0.5 },
  { label: 'Maintain', value: 0 },
  { label: 'Lose −0.25 kg/week', value: -0.25 },
  { label: 'Lose −0.5 kg/week', value: -0.5 },
];
const num = (s: string) => Number(s.replace(',', '.'));

/** Goal setup: body data + activity + weekly rate → calorie and macro targets (Mifflin-St Jeor). */
export default function FoodGoal() {
  const db = useSQLiteContext();
  const [sex, setSex] = useState<Profile['sex']>('male');
  const [age, setAge] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [loggedWeight, setLoggedWeight] = useState<number | null>(null);
  const [activity, setActivity] = useState(1.55);
  const [rate, setRate] = useState(0.25);
  const [water, setWater] = useState(3000);

  useEffect(() => {
    Promise.all([getProfile(db), latestWeight(db), getWaterGoal(db)]).then(([p, w, wg]) => {
      if (p) {
        setSex(p.sex);
        setAge(String(p.age));
        setHeight(String(p.heightCm));
        setActivity(p.activity);
        setRate(p.kgPerWeek);
      }
      const kg = w?.value ?? p?.weightKg;
      if (kg) setWeight(String(kg));
      setLoggedWeight(w?.value ?? null);
      setWater(wg);
    });
  }, [db]);

  const profile: Profile = { sex, age: num(age), heightCm: num(height), weightKg: num(weight), activity, kgPerWeek: rate };
  const valid = profile.age >= 10 && profile.age < 100 && profile.heightCm > 100 && profile.heightCm < 250 && profile.weightKg > 30 && profile.weightKg < 300;
  const t = valid ? targetsFor(profile) : null;

  const save = async () => {
    if (!t) return;
    await saveGoal(db, profile, t);
    await setWaterGoal(db, water);
    if (profile.weightKg !== loggedWeight) await logBody(db, 'weight', ymd(new Date()), profile.weightKg); // keeps Gym → Body in sync
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const field = (label: string, value: string, set: (s: string) => void, unit: string, last?: boolean) => (
    <Row label={label} last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TextInput
          value={value}
          onChangeText={set}
          keyboardType="decimal-pad"
          placeholder="–"
          placeholderTextColor={paper.faint}
          accessibilityLabel={`${label} in ${unit}`}
          style={{ minWidth: 64, textAlign: 'right', fontFamily: font.capsBold, fontSize: 17, color: paper.ink, paddingVertical: 8 }}
        />
        <Text style={type.caps}>{unit}</Text>
      </View>
    </Row>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Goal',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label="Save" filled onPress={save} />,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.xl, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <Section title="You">
          <PickerRow label="Sex" value={sex} options={[{ label: 'Male', value: 'male' }, { label: 'Female', value: 'female' }]} onChange={setSex} />
          {field('Age', age, setAge, 'years')}
          {field('Height', height, setHeight, 'cm')}
          {field('Body weight', weight, setWeight, 'kg', true)}
        </Section>
        {loggedWeight == null ? <Text style={{ ...type.small, marginTop: -space.l }}>No weight logged in Gym → Body yet; saving logs this one for today.</Text> : null}
        <Section title="Plan">
          <PickerRow label="Activity" value={activity} options={ACTIVITY.map((a) => ({ label: a.label, value: a.factor }))} onChange={setActivity} />
          <PickerRow label="Goal" value={rate} options={RATES} onChange={setRate} />
          <PickerRow label="Water" value={water} options={[2000, 2500, 3000, 3500, 4000].map((ml) => ({ label: `${ml / 1000} L a day`, value: ml }))} onChange={setWater} last />
        </Section>
        <Section title="Daily targets">
          <Row label="Calories">
            <Text style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink }}>{t ? `${t.kcal} kcal` : '–'}</Text>
          </Row>
          <Row label="Protein (2 g/kg)">
            <Text style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink }}>{t ? `${t.protein} g` : '–'}</Text>
          </Row>
          <Row label="Fat (25 %)">
            <Text style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink }}>{t ? `${t.fat} g` : '–'}</Text>
          </Row>
          <Row label="Carbs (the rest)" last>
            <Text style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink }}>{t ? `${t.carbs} g` : '–'}</Text>
          </Row>
        </Section>
        <Text style={type.small}>
          {valid
            ? `Resting burn ${Math.round(bmr(profile))} kcal × activity ${activity} = ${Math.round(bmr(profile) * activity)} kcal, ${rate >= 0 ? '+' : '−'} ${Math.abs(Math.round((rate * 7700) / 7))} kcal for ${Math.abs(rate)} kg a week. After a week or two of logging food and weight, the Food tab suggests a target from your real burn.`
            : 'Fill in age, height and weight to see your targets.'}
        </Text>
      </ScrollView>
    </>
  );
}
