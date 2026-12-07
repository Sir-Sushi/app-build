import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { PickerRow, Row, Section, SwitchRow } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { PresetKeys } from '@/components/preset-keys';
import { getFood, type Food } from '@/food';
import { fmtTime } from '@/lib/dates';
import { pickFood } from '@/lib/picker';
import { ANCHORS, EVERY_DAY, fmtDose, UNITS } from '@/lib/supplement-time';
import { colors, font, keys, keyText, paper, space, type } from '@/lib/theme';
import { requestNotificationAccess } from '@/notifications';
import { deleteSupplementWithUndo, genericWhey, getBedtime, getSupplement, PRESETS, saveSupplement, setBedtime, type Supplement } from '@/supplements';

const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first; the numbers are Date.getDay()
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WHEY = { name: 'Protein powder', brand: 'Generic whey', kcal: 380, protein: 78 }; // as genericWhey() makes it
const hmToDate = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return new Date(new Date().setHours(h, m, 0, 0));
};
const num = (s: string) => Number(s.replace(',', '.'));

/** Add (no id; `preset` fills it in) or edit a supplement: name, dose, when (tied to the plan), days, and macros for a powder. */
export default function SupplementEditor() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ id?: string; preset?: string }>();
  const id = params.id ? Number(params.id) : undefined;

  const preset = id ? undefined : PRESETS.find((p) => p.key === params.preset); // a preset tapped in Food fills the form in

  const [existing, setExisting] = useState<Supplement | null>(null);
  const [name, setName] = useState<string>(preset?.name ?? '');
  const [dose, setDose] = useState(preset ? String(preset.dose) : '');
  const [unit, setUnit] = useState<string>(preset?.unit ?? 'g');
  const [anchor, setAnchor] = useState<string>(preset?.anchor ?? 'breakfast');
  const [time, setTime] = useState(() => hmToDate('09:00'));
  const [bedtime, setBed] = useState(() => hmToDate('22:30'));
  const [days, setDays] = useState(EVERY_DAY);
  const [food, setFood] = useState<Food | 'whey' | null>(preset?.key === 'protein' ? 'whey' : null); // 'whey': the generic food, made on save
  const [grams, setGrams] = useState(preset?.key === 'protein' ? String(preset.dose) : '');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const applyPreset = (key: string) => {
    const p = PRESETS.find((x) => x.key === key);
    if (!p) return;
    setName(p.name);
    setDose(String(p.dose));
    setUnit(p.unit);
    setAnchor(p.anchor);
    setFood(key === 'protein' ? 'whey' : null);
    setGrams(key === 'protein' ? String(p.dose) : '');
  };

  useEffect(() => {
    getBedtime(db).then((b) => setBed(hmToDate(b)));
    if (!id) return;
    getSupplement(db, id).then(async (s) => {
      if (!s) return router.back();
      setExisting(s);
      setName(s.name);
      setDose(String(s.dose));
      setUnit(s.unit);
      setAnchor(s.anchor);
      if (s.time) setTime(hmToDate(s.time));
      setDays(s.days);
      setFood(s.food_id ? await getFood(db, s.food_id) : null);
      setGrams(s.grams ? String(s.grams) : '');
      setActive(!!s.active);
    });
  }, [db, id]);

  const per = food === 'whey' ? WHEY : food;
  const g = num(grams);
  const macros = per && g > 0 ? `${Math.round((per.kcal * g) / 100)} kcal · ${Math.round((per.protein * g) / 100)} g protein` : null;

  const chooseFood = async () => {
    const picked = await pickFood();
    if (!picked) return;
    const f = await getFood(db, picked);
    if (!f) return;
    setFood(f);
    if (!grams) setGrams(f.serving_g ? String(f.serving_g) : unit === 'g' && dose ? dose : '');
  };

  const save = async () => {
    const d = num(dose);
    if (!name.trim()) return Alert.alert('Name it first', 'For example Creatine or Vitamin D.');
    if (!(d > 0)) return Alert.alert('Add a dose', 'How much you take each time, like 5 g or 2000 IU.');
    if (!days) return Alert.alert('Pick at least one day');
    if (food && !(g > 0)) return Alert.alert('How many grams per dose?', 'Needed to count it in your food totals.');
    setSaving(true);
    try {
      const foodId = food === 'whey' ? await genericWhey(db) : (food?.id ?? null);
      if (anchor === 'bedtime') await setBedtime(db, fmtTime(bedtime));
      await requestNotificationAccess().catch(() => false); // reminders need it (asked once), before they're scheduled on save
      await saveSupplement(
        db,
        { name: name.trim(), dose: d, unit, anchor, time: anchor === 'time' ? fmtTime(time) : null, days, food_id: foodId, grams: foodId ? g : null, active: active ? 1 : 0 },
        id,
      );
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', String(e)); // the form stays open, nothing is lost
    }
  };

  const remove = () => {
    if (!existing) return;
    deleteSupplementWithUndo(db, existing);
    router.back();
  };

  const toggleDay = (day: number) => {
    Haptics.selectionAsync();
    setDays((x) => x ^ (1 << day));
  };

  const anchorNote =
    anchor === 'pre' || anchor === 'post'
      ? `Follows your gym slot. On a rest day it moves to ${anchor === 'pre' ? 'lunch' : 'dinner'}.`
      : anchor === 'bedtime'
        ? 'Bedtime is shared by everything you take before bed.'
        : anchor === 'time'
          ? null
          : 'Follows the planned meal time when it moves.';

  return (
    <>
      <Stack.Screen
        options={{
          title: id ? 'Edit supplement' : 'New supplement',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label={saving ? 'Saving…' : 'Save'} onPress={save} />,
        }}
      />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: space.l, gap: space.xl }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {!id ? (
          <View style={{ gap: space.s }}>
            <Text accessibilityRole="header" style={{ ...type.caps, paddingHorizontal: space.l }}>
              Start from
            </Text>
            <PresetKeys onPick={applyPreset} selected={PRESETS.find((p) => p.name === name)?.key} />
          </View>
        ) : null}

        <Section>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Name"
            autoFocus={!id && !params.preset}
            returnKeyType="done"
            placeholderTextColor={paper.mute}
            accessibilityLabel="Name"
            style={{ fontFamily: font.medium, fontSize: 17, color: paper.ink, padding: space.l, borderBottomWidth: 1, borderBottomColor: paper.hair }}
          />
          <Row label="Dose">
            <TextInput
              value={dose}
              onChangeText={setDose}
              placeholder="0"
              keyboardType="decimal-pad"
              placeholderTextColor={paper.mute}
              accessibilityLabel={`Dose in ${unit}`}
              style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink, minWidth: 90, minHeight: 44, textAlign: 'right', fontVariant: ['tabular-nums'] }}
            />
          </Row>
          <PickerRow label="Unit" value={unit} options={UNITS.map((u) => ({ value: u, label: fmtDose(2, u).slice(2) }))} onChange={setUnit} last />
        </Section>

        <View style={{ gap: space.s }}>
          <Section title="When">
            <PickerRow label="Take it" value={anchor} options={ANCHORS.map((a) => ({ value: a.id, label: a.label }))} onChange={setAnchor} last={anchor !== 'time' && anchor !== 'bedtime'} />
            {anchor === 'time' ? (
              <Row label="Time" last>
                <DateTimePicker value={time} mode="time" display="compact" onChange={(_, d) => d && setTime(d)} />
              </Row>
            ) : null}
            {anchor === 'bedtime' ? (
              <Row label="Bedtime" last>
                <DateTimePicker value={bedtime} mode="time" display="compact" onChange={(_, d) => d && setBed(d)} />
              </Row>
            ) : null}
          </Section>
          {anchorNote ? <Text style={{ ...type.small, paddingHorizontal: space.l }}>{anchorNote} The reminder moves with it.</Text> : null}
        </View>

        <View style={{ gap: space.s }}>
          <Text accessibilityRole="header" style={{ ...type.caps, paddingHorizontal: space.l }}>
            Days
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {WEEK.map((d) => {
              const on = ((days >> d) & 1) === 1;
              return (
                <Pressable
                  key={d}
                  onPress={() => toggleDay(d)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={DAY_NAMES[d]}
                  style={({ pressed }) => ({
                    ...(on ? keys.black : keys.light),
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [{ translateY: pressed ? 2 : 0 }],
                  })}
                >
                  <Text style={{ fontFamily: font.capsBold, fontSize: 14, color: on ? keyText.black.title : keyText.light.sub }}>{DAY_NAMES[d][0]}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: space.s }}>
          <Section title="Food totals">
            <SwitchRow label="Count in macros" value={!!food} onChange={(v) => (v ? chooseFood() : setFood(null))} last={!food} />
            {food ? (
              <>
                <Pressable onPress={chooseFood} accessibilityRole="button" accessibilityLabel={`Food: ${per?.name}. Change`} accessibilityHint="Search or scan your product">
                  {({ pressed }) => (
                    <Row label="Food">
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1, opacity: pressed ? 0.6 : 1 }}>
                        <Text numberOfLines={1} style={{ ...type.small, flexShrink: 1, textAlign: 'right' }}>
                          {per?.brand ? `${per.name} · ${per.brand}` : per?.name}
                        </Text>
                        <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={paper.mute} />
                      </View>
                    </Row>
                  )}
                </Pressable>
                <Row label="Grams per dose" last>
                  <TextInput
                    value={grams}
                    onChangeText={setGrams}
                    placeholder="0"
                    keyboardType="decimal-pad"
                    placeholderTextColor={paper.mute}
                    accessibilityLabel="Grams per dose"
                    style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink, minWidth: 90, minHeight: 44, textAlign: 'right', fontVariant: ['tabular-nums'] }}
                  />
                </Row>
              </>
            ) : null}
          </Section>
          <Text style={{ ...type.small, paddingHorizontal: space.l }}>
            {food
              ? `Ticking it adds ${macros ?? 'its macros'} to the meal it's taken with; the rest of the day's meals are re-portioned.`
              : 'For powders and shakes. Pills stay out of your totals.'}
          </Text>
        </View>

        {id ? (
          <Section>
            <SwitchRow label="Active" value={active} onChange={setActive} last />
          </Section>
        ) : null}
        {id ? (
          <Section>
            <Pressable onPress={remove} style={{ padding: space.l, minHeight: 44 }} accessibilityRole="button">
              <Text style={{ fontFamily: font.medium, fontSize: 17, color: colors.danger, textAlign: 'center' }}>Delete supplement</Text>
            </Pressable>
          </Section>
        ) : null}
      </ScrollView>
    </>
  );
}
