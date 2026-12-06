import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { HeaderButton } from '@/components/header-button';
import { SectionHead } from '@/components/section-head';
import { deleteFood, deleteSavedMeal, logSavedMeal, savedMeals, searchLocal, searchOff, type Food, type SavedMeal } from '@/food';
import { ymd } from '@/lib/dates';
import { mealLabel } from '@/lib/nutrition';
import { resolveFoodPick } from '@/lib/picker';
import { font, keys, orange, paper, radius, space, type } from '@/lib/theme';

/** Add food to a meal: recents/frequent first, local search as you type, Open Food Facts on Search. mode=pick returns one food (recipe ingredients). */
export default function FoodAdd() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ date?: string; meal?: string; mode?: string }>();
  const picking = params.mode === 'pick';
  const date = params.date ?? ymd(new Date());
  const meal = params.meal ?? 'snacks';
  const [q, setQ] = useState('');
  const [local, setLocal] = useState<Food[]>([]);
  const [online, setOnline] = useState<Food[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meals, setMeals] = useState<SavedMeal[]>([]);
  const [version, setVersion] = useState(0);
  const picked = useRef(false);

  useEffect(() => {
    searchLocal(db, q).then(setLocal);
  }, [db, q, version]);
  useEffect(() => {
    if (!picking) savedMeals(db).then(setMeals);
  }, [db, picking, version]);
  useEffect(() => () => {
    if (picking && !picked.current) resolveFoodPick(null);
  }, [picking]);

  const searchOnline = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setOnline(await searchOff(db, q.trim()));
    } catch {
      setError('Open Food Facts is not reachable. Foods you used before still work offline.');
    } finally {
      setBusy(false);
    }
  };

  const open = (f: Food) => {
    if (picking) {
      picked.current = true;
      resolveFoodPick(f.id);
      return router.back();
    }
    router.push({ pathname: '/food-portion', params: { foodId: f.id, date, meal } });
  };

  const manage = (f: Food) => {
    if (f.source === 'off') return;
    ActionSheetIOS.showActionSheetWithOptions({ title: f.name, options: ['Edit', 'Delete', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 }, (i) => {
      if (i === 0) router.push(f.source === 'recipe' ? { pathname: '/recipe', params: { id: f.id } } : { pathname: '/food-edit', params: { mode: 'food', id: f.id } });
      if (i === 1) deleteFood(db, f.id).then(() => setVersion((v) => v + 1)); // logged days keep their values
    });
  };

  const logMeal = async (m: SavedMeal) => {
    await logSavedMeal(db, m.id, date, meal);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const tools: { icon: SFSymbol; label: string; onPress: () => void; off?: boolean }[] = [
    ...(picking
      ? []
      : [
          { icon: 'barcode.viewfinder' as const, label: 'Scan', onPress: () => router.push({ pathname: '/food-scan', params: { date, meal } }) },
          { icon: 'bolt' as const, label: 'Quick add', onPress: () => router.push({ pathname: '/food-edit', params: { mode: 'quick', date, meal } }) },
          { icon: 'square.and.pencil' as const, label: 'New food', onPress: () => router.push({ pathname: '/food-edit', params: { mode: 'food', date, meal } }) },
          { icon: 'frying.pan' as const, label: 'Recipe', onPress: () => router.push('/recipe') },
          // AI photo logging comes later (needs a Gemini key as a GitHub secret); this is its place.
          { icon: 'camera' as const, label: 'Photo · soon', off: true, onPress: () => Alert.alert('Photo logging is coming', 'Snap your plate and get foods + grams to confirm. It needs a free Gemini key first.') },
        ]),
  ];

  const row = (f: Food) => (
    <Pressable
      key={f.id}
      onPress={() => open(f)}
      onLongPress={() => manage(f)}
      accessibilityRole="button"
      accessibilityLabel={`${f.name}${f.brand ? `, ${f.brand}` : ''}, ${Math.round(f.kcal)} kcal per 100 grams`}
      accessibilityHint={f.source !== 'off' ? 'Hold to edit or delete' : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, minHeight: 56, paddingVertical: space.s, borderTopWidth: 1, borderTopColor: paper.hair, backgroundColor: pressed ? 'rgba(0,0,0,0.04)' : 'transparent' })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>
          {f.name}
        </Text>
        <Text numberOfLines={1} style={type.caps}>
          {[f.source === 'recipe' ? 'Recipe' : f.source === 'custom' ? 'My food' : f.brand, `${Math.round(f.kcal)} kcal/100 g`, `P ${Math.round(f.protein)}`, f.serving_label].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <SymbolView name={picking ? 'plus.circle' : 'chevron.right'} size={picking ? 22 : 14} tintColor={picking ? orange.base : paper.faint} />
    </Pressable>
  );

  const onlineOnly = online?.filter((o) => !local.some((l) => l.id === o.id)) ?? [];

  return (
    <>
      <Stack.Screen
        options={{
          title: picking ? 'Add ingredient' : mealLabel(meal),
          headerLeft: () => <HeaderButton label={picking ? 'Cancel' : 'Close'} onPress={() => router.back()} />,
        }}
      />
      <ScrollView style={{ flex: 1, backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: 80 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={{ paddingHorizontal: space.l, paddingTop: space.l, gap: space.s }}>
          <TextInput
            value={q}
            onChangeText={(t) => {
              setQ(t);
              setOnline(null);
            }}
            onSubmitEditing={searchOnline}
            returnKeyType="search"
            placeholder="Search foods, e.g. skyr or oats"
            placeholderTextColor={paper.faint}
            clearButtonMode="while-editing"
            autoCorrect={false}
            accessibilityLabel="Search foods"
            style={{ height: 44, borderRadius: radius.m, backgroundColor: paper.key, paddingHorizontal: space.m, fontFamily: font.medium, fontSize: 16, color: paper.ink, boxShadow: `inset 0 1px 3px rgba(0,0,0,0.12)` }}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, overflow: 'visible' }} contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l, paddingTop: 4, paddingBottom: 10 }}>
            {tools.map((t) => (
              <Pressable
                key={t.label}
                onPress={t.onPress}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                hitSlop={{ top: 2, bottom: 2 }}
                style={({ pressed }) => ({ ...keys.light, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.m, paddingHorizontal: space.m, height: 40, opacity: t.off ? 0.5 : 1, transform: [{ translateY: pressed ? 2 : 0 }] })}
              >
                <SymbolView name={t.icon} size={16} tintColor={paper.ink} />
                <Text style={{ fontFamily: font.title, fontSize: 14, color: paper.ink }}>{t.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {!q && meals.length ? (
          <>
            <SectionHead title="Saved meals" meta="hold to delete" />
            {meals.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => logMeal(m)}
                onLongPress={() =>
                  Alert.alert('Delete saved meal?', m.name, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => deleteSavedMeal(db, m.id).then(() => setVersion((v) => v + 1)) },
                  ])
                }
                accessibilityRole="button"
                accessibilityLabel={`Log ${m.name}: ${m.items} foods, ${Math.round(m.kcal)} kcal`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, minHeight: 52, borderTopWidth: 1, borderTopColor: paper.hair, backgroundColor: pressed ? 'rgba(0,0,0,0.04)' : 'transparent' })}
              >
                <SymbolView name="tray.full" size={18} tintColor={paper.ink} />
                <Text style={{ flex: 1, fontFamily: font.title, fontSize: 16, color: paper.ink }}>{m.name}</Text>
                <Text style={type.caps}>
                  {m.items} foods · {Math.round(m.kcal)} kcal
                </Text>
              </Pressable>
            ))}
          </>
        ) : null}

        <SectionHead title={q ? 'On this phone' : 'Recent and frequent'} meta={local.length ? undefined : q ? 'no match' : 'none yet'} />
        {local.map(row)}

        {q ? (
          <>
            <SectionHead title="Open Food Facts" />
            {online == null && !busy ? (
              <Pressable onPress={searchOnline} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, minHeight: 52 }}>
                <SymbolView name="magnifyingglass" size={18} tintColor={orange.base} />
                <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>Search online for “{q}”</Text>
              </Pressable>
            ) : null}
            {busy ? <ActivityIndicator style={{ padding: space.l }} color={paper.ink} /> : null}
            {error ? <Text style={{ ...type.small, color: orange.bottom, paddingHorizontal: space.l }}>{error}</Text> : null}
            {online && !onlineOnly.length && !busy ? <Text style={{ ...type.small, paddingHorizontal: space.l }}>Nothing new found. Try other words, scan the barcode, or create the food.</Text> : null}
            {onlineOnly.map(row)}
          </>
        ) : null}
      </ScrollView>
    </>
  );
}
