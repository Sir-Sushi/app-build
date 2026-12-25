import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { LayoutAnimation, Pressable, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { FoodRow } from '@/components/food-row';
import { Glass } from '@/components/glass';
import { KeyRow } from '@/components/key-row';
import { Led } from '@/components/led';
import { MealKeys } from '@/components/meal-keys';
import { SectionHead } from '@/components/section-head';
import { deleteLog, type FoodLog } from '@/food';
import type { mealRows, MealRow } from '@/lib/meal-rows';
import { font, keys, keyText, kindColors, orange, paper, radius, rowTint, space, type } from '@/lib/theme';
import { deleteWithUndo } from '@/lib/undo';

type Row = MealRow<FoodLog>;
type Props = {
  date: string;
  day: ReturnType<typeof mealRows<FoodLog>>;
  eatenKcal: number;
  open: string | null; // the meal that's unfolded
  onOpen: (meal: string | null) => void;
  onChanged: () => void;
};

/**
 * The day's meals on one glass panel (DESIGN.md, Food "Meals"): what's planned and what was eaten, in the order of the day. A row's
 * key logs into the meal (or confirms its planned food); tapping the row unfolds its foods and every way to log. On a planned day the
 * meals outside the plan wait as small keys below.
 */
export function MealsPanel({ date, day, eatenKcal, open, onOpen, onChanged }: Props) {
  const still = useReducedMotion();
  const unfold = (meal: string | null) => {
    Haptics.selectionAsync();
    if (!still) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    onOpen(meal);
  };
  const { rows, toEat } = day;
  const hasPlan = rows.some((r) => r.time != null);
  const shown = rows.filter((r) => !hasPlan || r.state !== 'empty' || r.meal === open);
  const others = rows.filter((r) => !shown.includes(r));
  const meta = toEat.meals ? `${toEat.meals} to eat · ${Math.round(toEat.kcal)} kcal` : `${Math.round(eatenKcal)} kcal eaten`;

  return (
    <>
      <SectionHead title="Meals" meta={meta} />
      <Glass style={{ marginHorizontal: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>
        {shown.map((r, i) => (
          <View key={r.meal} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: paper.hair, backgroundColor: r.next ? rowTint.live : 'transparent' }}>
            <Head row={r} date={date} timed={hasPlan} open={r.meal === open} onToggle={() => unfold(r.meal === open ? null : r.meal)} onLog={() => onOpen(r.meal)} />
            {r.meal === open ? <Unfolded row={r} date={date} onTouch={() => onOpen(r.meal)} onChanged={onChanged} /> : null}
          </View>
        ))}
        {others.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, padding: space.m, borderTopWidth: 1, borderTopColor: paper.hair }}>
            {others.map((r) => (
              <Pressable
                key={r.meal}
                onPress={() => unfold(r.meal)}
                accessibilityRole="button"
                accessibilityLabel={`Add ${r.label.toLowerCase()}`}
                accessibilityHint="Not in the plan. Shows the ways to log it"
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: space.m, borderRadius: radius.m, borderCurve: 'continuous', borderWidth: 1, borderColor: paper.keyEdge, backgroundColor: pressed ? rowTint.pressed : 'transparent' })}
              >
                <SymbolView name="plus" size={12} weight="bold" tintColor={paper.mute} />
                <Text style={{ ...type.small, color: paper.ink }}>{r.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Glass>
    </>
  );
}

/** What stands under a meal's name: its foods, or why there are none. */
function detail(r: Row, open: boolean) {
  if (r.foods.length && open) return r.state === 'planned' ? 'Planned' : r.foods.length === 1 ? '1 food' : `${r.foods.length} foods`; // the foods themselves are listed below
  if (r.foods.length) return r.foods.map((f) => `${f.name.split(' · ')[0]}${f.planned && f.grams ? ` ${Math.round(f.grams)} g` : ''}`).join(' · ');
  return r.state === 'aim' ? 'No food chosen yet' : 'Nothing logged';
}

function Head({ row: r, date, timed, open, onToggle, onLog }: { row: Row; date: string; timed: boolean; open: boolean; onToggle: () => void; onLog: () => void }) {
  const eaten = r.state === 'eaten';
  const quiet = r.state === 'empty' || r.state === 'skipped';
  const numbers = r.state === 'aim' || r.foods.length > 0;
  const sub = detail(r, open);
  const tone = r.next ? 'orange' : 'light';
  const confirm = r.state === 'planned';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[r.time, r.label, eaten ? 'eaten' : r.next ? 'next' : null, sub, numbers ? `${r.state === 'aim' ? 'aim ' : ''}${Math.round(r.kcal)} kilocalories, ${Math.round(r.protein)} grams protein` : null].filter(Boolean).join(', ')}
        accessibilityHint={open ? 'Folds the meal' : 'Shows its foods and the ways to log'}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, paddingLeft: space.m, paddingRight: open ? space.m : space.s, paddingVertical: space.s, backgroundColor: pressed ? rowTint.pressed : 'transparent' })}
      >
        {/* when, with the LED on the next meal or a check on an eaten one; narrow on a day without any times */}
        <View style={{ width: timed ? 44 : 18, alignItems: 'center', gap: 4 }}>
          {r.time ? <Text style={{ ...type.time, fontSize: 13, color: r.next ? orange.edge : paper.mute }}>{r.time}</Text> : null}
          {r.next ? <Led on /> : eaten ? <SymbolView name="checkmark.circle.fill" size={r.time ? 14 : 18} tintColor={kindColors.meal.icon} /> : null}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
            <Text numberOfLines={1} style={{ ...type.item, flex: 1, color: quiet ? paper.mute : paper.ink }}>
              {r.label}
            </Text>
            {numbers ? (
              <Text style={{ fontFamily: font.capsBold, fontSize: 15, color: eaten ? paper.ink : paper.mute, fontVariant: ['tabular-nums'] }}>
                {r.state === 'aim' ? <Text style={type.caps}>aim </Text> : null}
                {Math.round(r.kcal)}
                <Text style={type.caps}> kcal</Text>
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
            <Text numberOfLines={2} style={{ ...type.small, flex: 1 }}>
              {sub}
            </Text>
            {numbers ? <Text style={{ ...type.caps, letterSpacing: 0.8, fontVariant: ['tabular-nums'] }}>{Math.round(r.protein)} g protein</Text> : null}
          </View>
        </View>
        {open ? (
          <View style={{ width: 38, marginLeft: -space.xs, alignItems: 'center' }}>
            <SymbolView name="chevron.up" size={13} weight="semibold" tintColor={paper.mute} />
          </View>
        ) : null}
      </Pressable>
      {/* folded, the row carries its one likely action; unfolded, the keys below take over */}
      {open ? null : (
        <Pressable
          onPress={() => {
            onLog(); // the meal is unfolded when you come back
            router.push({ pathname: confirm ? '/food-confirm' : '/food-add', params: { date, meal: r.meal } });
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={confirm ? `Confirm ${r.label.toLowerCase()} as eaten` : `Log food to ${r.label.toLowerCase()}`}
          style={({ pressed }) => ({ ...keys[tone], width: 38, height: 38, marginRight: space.m, borderRadius: radius.m, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
        >
          <SymbolView name={confirm ? 'checkmark' : 'plus'} size={16} weight="bold" tintColor={keyText[tone].title} />
        </Pressable>
      )}
    </View>
  );
}

/** An open meal: its foods (tap for the portion, swipe to delete), confirming what was planned, the ways to log, and the full view. */
function Unfolded({ row: r, date, onTouch, onChanged }: { row: Row; date: string; onTouch: () => void; onChanged: () => void }) {
  const db = useSQLiteContext();
  return (
    // a touch keeps this meal open: otherwise it would fold as soon as its food is logged and the next meal is up
    <View onTouchStart={onTouch} style={{ paddingHorizontal: space.m, paddingTop: space.xs }}>
      {/* FoodRow and KeyRow carry the screen's side margins; cancel them inside the panel */}
      <View style={{ marginHorizontal: -space.l }}>
        {r.foods.map((l) => (
          <FoodRow key={l.id} log={l} flat onDelete={() => deleteWithUndo(`f${l.id}`, l.name, () => deleteLog(db, l.id))} />
        ))}
        {r.state === 'planned' ? (
          <KeyRow tone="black" title={`Ate ${r.label.toLowerCase()}?`} sub="Confirm the planned foods, adjust portions" onPress={() => router.push({ pathname: '/food-confirm', params: { date, meal: r.meal } })} />
        ) : null}
      </View>
      <MealKeys date={date} meal={r.meal} entries={r.foods} onChanged={onChanged} />
      <Pressable
        onPress={() => router.push({ pathname: '/food-meal', params: { date, meal: r.meal } })}
        accessibilityRole="button"
        accessibilityLabel={`${r.label} in detail`}
        accessibilityHint="Its macros and the last 7 days"
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginTop: space.xs, opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={type.small}>Macros and last 7 days</Text>
        <SymbolView name="chevron.right" size={11} weight="semibold" tintColor={paper.mute} />
      </Pressable>
    </View>
  );
}
