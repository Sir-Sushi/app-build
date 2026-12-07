import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ActionSheetIOS, Alert, Pressable, Text, View } from 'react-native';
import { copyMeal, saveMeal, setAiKey, type FoodLog } from '@/food';
import { addDays, fmtShortDay, ymd } from '@/lib/dates';
import { mealLabel } from '@/lib/nutrition';
import { keys, keyText, radius, type } from '@/lib/theme';

/**
 * The ways to log into one meal, in order: Camera (AI estimate from a photo), barcode Scan, Open Food Facts search,
 * and a small ··· key for the rest (quick add, copy from another day, save as meal, confirm planned, AI key).
 */
export function MealKeys({ date, meal, entries, onChanged }: { date: string; meal: string; entries: FoodLog[]; onChanged: () => void }) {
  const db = useSQLiteContext();
  const label = mealLabel(meal);

  const copyFrom = () => {
    const day = new Date(`${date}T12:00:00`);
    const days = [1, 2, 3, 4, 5, 6, 7].map((n) => addDays(day, -n));
    const options = days.map((d, i) => (i === 0 ? `Previous day (${fmtShortDay(d)})` : fmtShortDay(d)));
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Copy ${label} from`,
        options: [...options, 'Cancel'],
        cancelButtonIndex: options.length,
      },
      async (i) => {
        if (i >= days.length) return;
        const future = date > ymd(new Date());
        const n = await copyMeal(db, ymd(days[i]), meal, date, meal, future); // copied into a future day = planned
        if (!n) Alert.alert('Nothing to copy', `No ${label.toLowerCase()} logged on ${fmtShortDay(days[i])}.`);
        onChanged();
      },
    );
  };

  const more = () => {
    const planned = entries.some((e) => e.planned);
    const options = ['Quick add calories', 'Copy from another day…', ...(entries.length ? ['Save as meal…'] : []), ...(planned ? ['Confirm planned (eaten)'] : []), 'AI photo key…', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: label, options, cancelButtonIndex: options.length - 1 }, (i) => {
      const o = options[i];
      if (o === 'Quick add calories')
        router.push({
          pathname: '/food-edit',
          params: { mode: 'quick', date, meal },
        });
      if (o === 'Copy from another day…') copyFrom();
      if (o === 'Save as meal…')
        Alert.prompt(
          'Save as meal',
          `${entries.length} foods, log them again in one tap`,
          async (name) => {
            if (!name?.trim()) return;
            await saveMeal(db, name.trim(), entries);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          },
          'plain-text',
          label,
        );
      if (o === 'Confirm planned (eaten)') router.push({ pathname: '/food-confirm', params: { date, meal } });
      if (o === 'AI photo key…')
        Alert.prompt('Gemini API key', 'Free from aistudio.google.com. Used to estimate food from a photo and to sort new Gmail. Stored on this phone only. Leave empty to remove it.', (k) => setAiKey(db, k?.trim() || null), 'secure-text');
    });
  };

  const key = (icon: SFSymbol, title: string, a11y: string, onPress: () => void, tone: 'orange' | 'black' = 'black') => (
    <Pressable
      key={title}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => ({
        ...keys[tone],
        flex: 1,
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        borderRadius: radius.s + 2,
        transform: [{ translateY: pressed ? 2 : 0 }],
      })}
    >
      <SymbolView name={icon} size={17} tintColor={keyText[tone].title} />
      <Text
        numberOfLines={1}
        style={{
          ...type.caps,
          fontSize: 11,
          letterSpacing: 0.8,
          color: keyText[tone].sub,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {key('camera', 'Camera', `Photograph ${label} and estimate it with AI`, () => router.push({ pathname: '/food-photo', params: { date, meal } }), 'orange')}
      {key('barcode.viewfinder', 'Scan', `Scan a barcode into ${label}`, () => router.push({ pathname: '/food-scan', params: { date, meal } }))}
      {key('magnifyingglass', 'Food facts', `Search Open Food Facts for ${label}`, () => router.push({ pathname: '/food-add', params: { date, meal } }))}
      <Pressable
        onPress={more}
        hitSlop={{ left: 5, right: 5 }}
        accessibilityRole="button"
        accessibilityLabel={`More for ${label}: quick add, copy, save as meal`}
        style={({ pressed }) => ({
          ...keys.light,
          width: 34,
          minHeight: 48,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radius.s + 2,
          transform: [{ translateY: pressed ? 2 : 0 }],
        })}
      >
        <SymbolView name="ellipsis" size={15} tintColor={keyText.light.title} />
      </Pressable>
    </View>
  );
}
