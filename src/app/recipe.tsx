import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { SwipeRow } from '@/components/swipe-row';
import { getFood, getRecipeItems, saveRecipe, type RecipeItem } from '@/food';
import { fmtG, scale, sum } from '@/lib/nutrition';
import { pickFood } from '@/lib/picker';
import { font, orange, paper, space, type } from '@/lib/theme';

const askGrams = (title: string, current?: number) =>
  new Promise<number | null>((resolve) =>
    Alert.prompt(title, 'Grams', [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
      {
        text: 'OK',
        onPress: (t?: string) => {
          const g = Number((t ?? '').replace(',', '.'));
          resolve(Number.isFinite(g) && g > 0 ? g : null);
        },
      },
    ], 'plain-text', current ? fmtG(current) : '100', 'decimal-pad'),
  );

/** A recipe: ingredients in grams and how many servings the pot makes → a food you log per serving. */
export default function Recipe() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [name, setName] = useState('');
  const [servings, setServings] = useState('4');
  const [items, setItems] = useState<RecipeItem[]>([]);

  useEffect(() => {
    if (!id) return;
    Promise.all([getFood(db, Number(id)), getRecipeItems(db, Number(id))]).then(([f, it]) => {
      if (f) {
        setName(f.name);
        setServings(String(f.servings ?? 1));
      }
      setItems(it);
    });
  }, [db, id]);

  const addIngredient = async () => {
    const foodId = await pickFood();
    if (!foodId) return;
    const food = await getFood(db, foodId);
    const grams = food && (await askGrams(food.name, food.serving_g ?? undefined));
    if (food && grams) setItems((i) => [...i, { food, grams }]);
  };

  const n = Number(servings.replace(',', '.'));
  const total = sum(items.map((i) => scale(i.food, i.grams)));
  const per = n > 0 ? scale(total, 100 / n) : null;

  const save = async () => {
    if (!name.trim()) return Alert.alert('Name missing', 'Give the recipe a name.');
    if (!items.length) return Alert.alert('No ingredients', 'Add at least one ingredient.');
    if (!(n > 0)) return Alert.alert('Servings', 'How many servings does it make?');
    await saveRecipe(db, { id: id ? Number(id) : undefined, name: name.trim(), servings: n, items });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: id ? 'Edit recipe' : 'New recipe',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label="Save" filled onPress={save} />,
        }}
      />
      <ScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.xl, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <Section>
          <Row label="Name">
            <TextInput value={name} onChangeText={setName} placeholder="e.g. Chicken curry" placeholderTextColor={paper.faint} accessibilityLabel="Recipe name" style={{ flex: 1, marginLeft: space.l, textAlign: 'right', fontFamily: font.medium, fontSize: 16, color: paper.ink, paddingVertical: 8 }} />
          </Row>
          <Row label="Servings" last>
            <TextInput value={servings} onChangeText={setServings} keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel="Servings" style={{ minWidth: 60, textAlign: 'right', fontFamily: font.capsBold, fontSize: 17, color: paper.ink, paddingVertical: 8 }} />
          </Row>
        </Section>

        <View style={{ gap: space.s }}>
          <Text style={{ ...type.caps, paddingHorizontal: space.l }}>Ingredients · tap to change grams, swipe left to remove</Text>
          {items.map((it, i) => (
            <SwipeRow key={`${it.food.id}-${i}`} onSwipeLeft={() => setItems((all) => all.filter((_, j) => j !== i))}>
              <Pressable
                onPress={async () => {
                  const g = await askGrams(it.food.name, it.grams);
                  if (g) setItems((all) => all.map((x, j) => (j === i ? { ...x, grams: g } : x)));
                }}
                accessibilityRole="button"
                accessibilityLabel={`${it.food.name}, ${fmtG(it.grams)} grams`}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: space.l, backgroundColor: paper.body, borderTopWidth: 1, borderTopColor: paper.hair }}
              >
                <Text numberOfLines={1} style={{ flex: 1, ...type.body }}>
                  {it.food.name}
                </Text>
                <Text style={type.caps}>
                  {fmtG(it.grams)} g · {Math.round((it.food.kcal * it.grams) / 100)} kcal
                </Text>
              </Pressable>
            </SwipeRow>
          ))}
          <Pressable onPress={addIngredient} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, minHeight: 52 }}>
            <SymbolView name="plus.circle.fill" size={22} tintColor={orange.base} />
            <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>Add ingredient</Text>
          </Pressable>
        </View>

        {per ? (
          <Section title="Per serving">
            <Row label="Calories">
              <Text style={{ fontFamily: font.capsBold, fontSize: 17, color: paper.ink }}>{Math.round(per.kcal)} kcal</Text>
            </Row>
            <Row label="Protein · carbs · fat" last>
              <Text style={{ fontFamily: font.capsBold, fontSize: 15, color: paper.ink }}>
                {fmtG(per.protein)} · {fmtG(per.carbs)} · {fmtG(per.fat)} g
              </Text>
            </Row>
          </Section>
        ) : null}
      </ScrollView>
    </>
  );
}
