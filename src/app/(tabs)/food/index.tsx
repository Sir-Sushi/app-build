import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, LayoutAnimation, Pressable, ScrollView, Text, View } from 'react-native';
import { DatePickerStrip } from '@/components/date-picker-strip';
import { FoodDisplay } from '@/components/food-display';
import { FoodRow } from '@/components/food-row';
import { HeaderButton } from '@/components/header-button';
import { useTabHere } from '@/components/jarvis-screen-key';
import { KeyRow } from '@/components/key-row';
import { Led } from '@/components/led';
import { MealKeys } from '@/components/meal-keys';
import { MealPlanPanel } from '@/components/meal-plan-panel';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { SupplementSection } from '@/components/supplement-section';
import { WaterGauge } from '@/components/water-gauge';
import { adaptiveSuggestion, dayLogs, deleteLog, mealSlots, plannedMeals, type MealPlanSlot, getProfile, getTargets, getWaterGoal, saveGoal, setWater as saveWater, waterOn, type FoodLog } from '@/food';
import { fmtShortDay, sameDay, ymd } from '@/lib/dates';
import { MEALS, sum, type Profile, type Targets } from '@/lib/nutrition';
import { onDeleteCommitted, deleteWithUndo, useUndo } from '@/lib/undo';
import { onScheduled } from '@/scheduler';
import { onSupplementsChanged } from '@/supplements';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

const NO_DAYS = new Set<string>();
type Suggestion = Awaited<ReturnType<typeof adaptiveSuggestion>>;

/** The food diary: a display with what's left, water, then each meal's entries. */
export default function Food() {
  const db = useSQLiteContext();
  const [day, setDay] = useState(() => new Date());
  const [logs, setLogs] = useState<FoodLog[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [water, setWater] = useState({ ml: 0, goal: 3000, date: '' });
  const [suggestion, setSuggestion] = useState<Suggestion>(null);
  const [slots, setSlots] = useState<MealPlanSlot[]>([]); // when to eat and how much, from the scheduler
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof plannedMeals>>>([]); // the day's planned meals, for the Plan panel
  const [meal, setMeal] = useState<string>(currentMeal); // the meal the keys and the list below act on
  const { hidden } = useUndo();
  const date = ymd(day);
  useTabHere('food', { date, meal });

  const reload = useCallback(async () => {
    const [l, t, p, ml, goal, sl, pm] = await Promise.all([dayLogs(db, date), getTargets(db), getProfile(db), waterOn(db, date), getWaterGoal(db), mealSlots(db, date), plannedMeals(db, date)]);
    setSlots(sl);
    setPlan(pm);
    setLogs(l);
    setTargets(t);
    setProfile(p);
    setWater({ ml, goal, date });
    setSuggestion(p && t ? await adaptiveSuggestion(db, p, t) : null);
  }, [db, date]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  useEffect(() => onDeleteCommitted(reload), [reload]);
  useEffect(() => onScheduled(reload), [reload]); // meals re-planned while the tab is open
  useEffect(() => onSupplementsChanged(reload), [reload]); // a ticked shake is in the totals

  const shown = logs.filter((l) => !hidden.has(`f${l.id}`));
  const eaten = sum(shown.filter((l) => !l.planned));
  const plannedCount = shown.filter((l) => l.planned).length;
  const isToday = sameDay(day, new Date());

  const add = (meal: string) => router.push({ pathname: '/food-add', params: { date, meal } });

  const applySuggestion = () => {
    if (!suggestion || !profile) return;
    Alert.alert(
      'Adjust your target?',
      `From ${suggestion.days} logged days and your weight trend, you burn about ${suggestion.burn} kcal a day. For your goal that means ${suggestion.targets.kcal} kcal (now ${targets!.kcal}).`,
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Apply',
          onPress: () => saveGoal(db, profile, suggestion.targets).then(reload),
        },
      ],
    );
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: 120 }}>
      <PaperTitle
        title="Food"
        left={isToday ? 'Today' : fmtShortDay(day)}
        rightMeta={targets ? `${targets.kcal} kcal · ${targets.protein} g protein` : undefined}
        actions={
          <>
            <HeaderButton icon="chart.bar" label="Nutrition statistics" onPress={() => router.push('/food-stats')} />
            <HeaderButton icon="target" label="Goal and targets" onPress={() => router.push('/food-goal')} />
          </>
        }
      />
      <View style={{ marginBottom: space.l }}>
        <DatePickerStrip selected={day} onSelect={setDay} onToday={() => setDay(new Date())} month={false} busyDays={NO_DAYS} />
      </View>

      <FoodDisplay
        tag={day.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
        })}
        eaten={eaten}
        targets={targets}
        planned={plannedCount}
      />

      <MealPlanPanel date={date} planned={plan} eaten={shown.filter((l) => !l.planned)} now={new Date()} />

      {/* the day's meals on a rail: each row logs straight into its meal with +, tapping a row opens its foods and keys */}
      <SectionHead title="Meals" meta={`${Math.round(eaten.kcal)} kcal eaten`} />
      <View style={{ marginHorizontal: space.l }}>
        {MEALS.map((m, idx) => {
          const entries = shown.filter((l) => l.meal === m.id);
          const kcal = Math.round(sum(entries.filter((e) => !e.planned)).kcal);
          const planned = entries.some((e) => e.planned);
          const slot = entries.length ? undefined : slots.find((x) => x.meal === m.id); // timed, nothing logged yet
          const on = m.id === meal;
          const first = idx === 0;
          const last = idx === MEALS.length - 1;
          return (
            <View key={m.id} style={{ flexDirection: 'row' }}>
              {/* the rail with this meal's node */}
              <View style={{ width: 20, alignItems: 'center' }}>
                <View
                  style={{
                    position: 'absolute',
                    top: first ? 20 : 0,
                    bottom: last ? undefined : 0,
                    height: last ? 20 : undefined,
                    width: 2,
                    backgroundColor: paper.hair,
                  }}
                />
                <View
                  style={{
                    marginTop: 15,
                    width: on ? 12 : 10,
                    height: on ? 12 : 10,
                    borderRadius: 6,
                    backgroundColor: on ? orange.base : entries.length ? paper.ink : paper.body,
                    borderWidth: on || entries.length ? 0 : 2,
                    borderColor: paper.hair,
                    boxShadow: on ? `0 0 8px ${orange.base}` : undefined,
                  }}
                />
              </View>
              <View
                style={{
                  flex: 1,
                  paddingLeft: space.s,
                  paddingBottom: space.s,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.s,
                  }}
                >
                  <Pressable
                    onPress={() => {
                      if (on)
                        return router.push({
                          pathname: '/food-meal',
                          params: { date, meal: m.id },
                        }); // second tap: the full meal view
                      Haptics.selectionAsync();
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setMeal(m.id);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: on }}
                    accessibilityHint={on ? 'Opens the meal in detail' : 'Shows this meal'}
                    accessibilityLabel={`${m.label},${entries.length ? `${kcal} kilocalories` : slot ? `planned at ${slot.time}, aim ${Math.round(slot.kcal)} kilocalories` : 'nothing logged'}${planned ? ', planned food waiting' : ''}`}
                    style={({ pressed }) => ({
                      ...(on ? keys.light : {}),
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space.s,
                      minHeight: 44,
                      paddingHorizontal: on ? space.m : space.xs,
                      borderRadius: radius.m,
                      borderCurve: 'continuous',
                      transform: [{ translateY: pressed && on ? 2 : 0 }],
                      opacity: pressed && !on ? 0.6 : 1,
                    })}
                  >
                    <Text
                      style={{
                        ...type.item,
                        flex: 1,
                        color: entries.length || on ? paper.ink : paper.faint,
                      }}
                    >
                      {m.label}
                    </Text>
                    {planned ? <Led on /> : null}
                    {on ? <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={paper.mute} /> : null}
                    <Text
                      style={{
                        fontFamily: font.capsBold,
                        fontSize: 15,
                        color: entries.length ? paper.ink : slot ? paper.mute : paper.faint,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {entries.length ? kcal : slot ? slot.time : '–'}
                      {entries.length ? <Text style={{ ...type.caps, fontSize: 11 }}> kcal</Text> : null}
                      {slot ? <Text style={{ ...type.caps, fontSize: 11 }}> · {Math.round(slot.kcal)} kcal</Text> : null}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => add(m.id)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Log food to ${m.label}`}
                    style={({ pressed }) => ({
                      ...(on ? keys.orange : keys.light),
                      width: 38,
                      height: 38,
                      borderRadius: radius.s + 4,
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: [{ translateY: pressed ? 2 : 0 }],
                    })}
                  >
                    <SymbolView name="plus" size={16} weight="bold" tintColor={on ? keyText.orange.title : paper.ink} />
                  </Pressable>
                </View>

                {on ? (
                  <View style={{ marginTop: space.s, gap: space.s }}>
                    {/* FoodRow and KeyRow carry the screen's side margins; cancel them inside the rail */}
                    <View style={{ marginHorizontal: -space.l }}>
                      {entries.map((l) => (
                        <FoodRow key={l.id} log={l} onDelete={() => deleteWithUndo(`f${l.id}`, l.name, () => deleteLog(db, l.id))} />
                      ))}
                    </View>
                    {!entries.length ? <Text style={type.small}>Nothing yet. Log, scan, or copy it from another day.</Text> : null}
                    <MealKeys date={date} meal={m.id} entries={entries} onChanged={reload} />
                    {planned ? (
                      <View style={{ marginHorizontal: -space.l }}>
                        <KeyRow
                          tone="black"
                          title={`Ate ${m.label.toLowerCase()}?`}
                          sub="Confirm the planned foods, adjust portions"
                          onPress={() =>
                            router.push({
                              pathname: '/food-confirm',
                              params: { date, meal: m.id },
                            })
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      <SupplementSection date={date} />

      {!targets ? (
        <View style={{ marginTop: space.l }}>
          <KeyRow tone="orange" title="Set up your goal" sub="Lean gain: calories and macros from your weight" onPress={() => router.push('/food-goal')} />
        </View>
      ) : null}
      {suggestion ? (
        <View style={{ marginTop: space.l }}>
          <KeyRow tone="black" title={`Target: ${suggestion.targets.kcal} kcal?`} sub={`You burn ~${suggestion.burn} kcal/day (last ${suggestion.days} days)`} onPress={applySuggestion} />
        </View>
      ) : null}

      <SectionHead title="Water" meta="tap a glass" />
      <WaterGauge
        key={water.date} // a newly loaded day mounts at its level instead of pouring
        ml={water.ml}
        goal={water.goal}
        onSet={(ml) => {
          setWater((w) => ({ ...w, ml })); // instant, the save follows
          saveWater(db, date, ml);
        }}
      />
      <Text
        style={{
          ...type.small,
          paddingHorizontal: space.l,
          paddingTop: space.xl,
        }}
      >
        Food data from Open Food Facts (ODbL), openfoodfacts.org
      </Text>
    </ScrollView>
  );
}

/** The meal that fits the time of day, for the + key. */
function currentMeal() {
  const h = new Date().getHours();
  return h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snacks' : 'dinner';
}
