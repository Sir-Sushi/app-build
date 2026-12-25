import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { DatePickerStrip } from '@/components/date-picker-strip';
import { FoodDisplay } from '@/components/food-display';
import { HeaderButton } from '@/components/header-button';
import { useTabHere } from '@/components/jarvis-screen-key';
import { KeyRow } from '@/components/key-row';
import { MealsPanel } from '@/components/meals-panel';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { SupplementSection } from '@/components/supplement-section';
import { WaterGauge } from '@/components/water-gauge';
import { adaptiveSuggestion, dayLogs, mealSlots, plannedMeals, type MealPlanSlot, getProfile, getTargets, getWaterGoal, saveGoal, setWater as saveWater, waterOn, type FoodLog } from '@/food';
import { fmtShortDay, sameDay, ymd } from '@/lib/dates';
import { mealRows } from '@/lib/meal-rows';
import { sum, type Profile, type Targets } from '@/lib/nutrition';
import { onDeleteCommitted, useUndo } from '@/lib/undo';
import { mealAt } from '@/lib/widget-data';
import { onScheduled } from '@/scheduler';
import { onSupplementsChanged } from '@/supplements';
import { onWaterTaps } from '@/widgets';
import { paper, space, type } from '@/lib/theme';

const NO_DAYS = new Set<string>();
type Suggestion = Awaited<ReturnType<typeof adaptiveSuggestion>>;

/** The food diary: a display with what's left, the day's meals (plan and entries in one), supplements, water. */
export default function Food() {
  const db = useSQLiteContext();
  const [day, setDay] = useState(() => new Date());
  const [logs, setLogs] = useState<FoodLog[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [water, setWater] = useState({ ml: 0, goal: 3000, date: '' });
  const [suggestion, setSuggestion] = useState<Suggestion>(null);
  const [slots, setSlots] = useState<MealPlanSlot[]>([]); // when to eat and how much, from the scheduler
  const [toEat, setToEat] = useState<string[]>([]); // meals still to eat, even with a supplement's shake logged in them
  const [picked, setPicked] = useState<{ date: string; meal: string | null } | null>(null); // the meal you unfolded that day (null: all folded)
  const { hidden } = useUndo();
  const date = ymd(day);

  const reload = useCallback(async () => {
    const [l, t, p, ml, goal, sl, pm] = await Promise.all([dayLogs(db, date), getTargets(db), getProfile(db), waterOn(db, date), getWaterGoal(db), mealSlots(db, date), plannedMeals(db, date)]);
    setSlots(sl);
    setToEat(pm.map((m) => m.meal));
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
  useEffect(() => onWaterTaps(reload), [reload]); // glasses tapped on the widget

  const shown = logs.filter((l) => !hidden.has(`f${l.id}`));
  const eaten = sum(shown.filter((l) => !l.planned));
  const plannedCount = shown.filter((l) => l.planned).length;
  const isToday = sameDay(day, new Date());

  const now = new Date();
  const meals = mealRows(date, ymd(now), now.getTime(), shown, slots, toEat);
  // unfolded until you choose: today's next meal, or without a plan the one that fits the time of day
  const planned = meals.rows.some((r) => r.time != null);
  const open = picked?.date === date ? picked.meal : isToday ? (meals.rows.find((r) => r.next)?.meal ?? (planned ? null : mealAt(now))) : null;
  useTabHere('food', { date, meal: open ?? mealAt(now) });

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

      <MealsPanel date={date} day={meals} eatenKcal={eaten.kcal} open={open} onOpen={(m) => setPicked({ date, meal: m })} onChanged={reload} />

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
