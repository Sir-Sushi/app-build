import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { JARVIS_ROOM } from '@/components/jarvis-key';
import { ChartScrollView } from '@/components/chart-touch';
import { BarChart } from '@/components/bar-chart';
import { DisplayShell } from '@/components/display-panel';
import { FoodRow } from '@/components/food-row';
import { HeaderButton } from '@/components/header-button';
import { KeyRow } from '@/components/key-row';
import { MealKeys } from '@/components/meal-keys';
import { SectionHead } from '@/components/section-head';
import { dayLogs, deleteLog, getTargets, mealTotals, type FoodLog } from '@/food';
import { addDays, fmtShortDay, fromYmd, ymd } from '@/lib/dates';
import { avgLogged, dailySeries, fmtG, MEALS, sum, type DayRow, type Targets } from '@/lib/nutrition';
import { deleteWithUndo, onDeleteCommitted, useUndo } from '@/lib/undo';
import { font, keys, orange, paper, radius, space, type } from '@/lib/theme';

const caps = {
  fontFamily: font.caps,
  fontSize: 12,
  letterSpacing: 1.4,
  color: paper.displayText,
  textTransform: 'uppercase' as const,
};

/** One meal in full: its calories and macros (and their share of the day), every food, the last week of it, and the logging keys. */
export default function FoodMeal() {
  const db = useSQLiteContext();
  const p = useLocalSearchParams<{ date: string; meal: string }>();
  const meal = MEALS.find((m) => m.id === p.meal) ?? MEALS[0];
  const [logs, setLogs] = useState<FoodLog[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [week, setWeek] = useState<DayRow[]>([]);
  const { hidden } = useUndo();
  const day = fromYmd(p.date);
  const dates = Array.from({ length: 7 }, (_, i) => ymd(addDays(day, i - 6)));

  const reload = useCallback(async () => {
    const [l, t, w] = await Promise.all([dayLogs(db, p.date), getTargets(db), mealTotals(db, ymd(addDays(fromYmd(p.date), -6)), p.date)]);
    setLogs(l);
    setTargets(t);
    setWeek(w);
  }, [db, p.date]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  useEffect(() => onDeleteCommitted(reload), [reload]);

  const shown = logs.filter((l) => !hidden.has(`f${l.id}`));
  const entries = shown.filter((l) => l.meal === meal.id);
  const eaten = entries.filter((e) => !e.planned);
  const total = sum(eaten);
  const dayTotal = sum(shown.filter((l) => !l.planned));
  const share = dayTotal.kcal > 0 ? Math.round((total.kcal / dayTotal.kcal) * 100) : 0;
  const macroKcal = total.protein * 4 + total.carbs * 4 + total.fat * 9;
  const split = [
    {
      label: 'Protein',
      g: total.protein,
      kcal: total.protein * 4,
      goal: targets?.protein,
      color: paper.displayText,
    },
    {
      label: 'Carbs',
      g: total.carbs,
      kcal: total.carbs * 4,
      goal: targets?.carbs,
      color: paper.displayMute,
    },
    {
      label: 'Fat',
      g: total.fat,
      kcal: total.fat * 9,
      goal: targets?.fat,
      color: orange.top,
    },
  ];
  const kcalWeek = dailySeries(week, dates, 'kcal', meal.id);
  const proteinWeek = dailySeries(week, dates, 'protein', meal.id);

  return (
    <>
      <Stack.Screen
        options={{
          title: meal.label,
          headerRight: () => <HeaderButton label="Done" filled onPress={() => router.back()} />,
        }}
      />
      <ChartScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingTop: space.l, paddingBottom: JARVIS_ROOM }}>
        <DisplayShell
          label={`${meal.label}, ${fmtShortDay(day)}. ${Math.round(total.kcal)} kilocalories, ${share} percent of the day. Protein ${fmtG(total.protein)} grams, carbs ${fmtG(total.carbs)} grams, fat ${fmtG(total.fat)} grams.`}
        >
          <Text style={caps}>
            {meal.time} · {fmtShortDay(day)}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'baseline',
              gap: space.s,
              marginTop: space.s,
            }}
          >
            <Text
              style={{
                fontFamily: font.dot,
                fontSize: 64,
                lineHeight: 72,
                color: paper.displayText,
                paddingRight: 8,
              }}
            >
              {Math.round(total.kcal)}
            </Text>
            <Text style={caps}>kcal</Text>
          </View>
          <Text style={{ ...caps, color: paper.displayMute }}>
            {share}% of today
            {targets ? ` · ${Math.round((total.kcal / targets.kcal) * 100)}% of your ${targets.kcal} goal` : ''}
          </Text>
          {/* where the meal's calories come from */}
          <View
            style={{
              flexDirection: 'row',
              height: 8,
              borderRadius: 4,
              overflow: 'hidden',
              backgroundColor: paper.displayTrack,
              marginTop: space.m,
            }}
          >
            {macroKcal > 0
              ? split.map((s) => (
                  <View
                    key={s.label}
                    style={{
                      flex: s.kcal / macroKcal,
                      backgroundColor: s.color,
                    }}
                  />
                ))
              : null}
          </View>
          <View style={{ flexDirection: 'row', gap: space.m, marginTop: space.s }}>
            {split.map((s) => (
              <View key={s.label} style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: s.color,
                    }}
                  />
                  <Text style={{ ...caps, fontSize: 11 }}>{s.label}</Text>
                </View>
                <Text
                  style={{
                    fontFamily: font.capsBold,
                    fontSize: 16,
                    color: paper.displayText,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {fmtG(s.g)} g
                </Text>
                <Text style={{ ...caps, fontSize: 11, color: paper.displayMute }}>
                  {macroKcal > 0 ? `${Math.round((s.kcal / macroKcal) * 100)}% kcal` : '–'}
                  {s.goal ? ` · ${Math.round((s.g / s.goal) * 100)}% day` : ''}
                </Text>
              </View>
            ))}
          </View>
        </DisplayShell>

        <View
          style={{
            flexDirection: 'row',
            gap: space.s,
            marginHorizontal: space.l,
            marginTop: space.l,
          }}
        >
          {[
            { label: 'Fibre', v: total.fibre },
            { label: 'Sugar', v: total.sugar },
            { label: 'Salt', v: total.salt },
            { label: 'Foods', v: eaten.length, unit: '' },
          ].map((c) => (
            <View
              key={c.label}
              style={{
                ...keys.light,
                flex: 1,
                borderRadius: radius.m,
                padding: space.s + 2,
                gap: 2,
              }}
            >
              <Text style={{ ...type.caps, fontSize: 11 }}>{c.label}</Text>
              <Text
                style={{
                  fontFamily: font.capsBold,
                  fontSize: 16,
                  color: paper.ink,
                }}
              >
                {c.v == null ? '–' : `${fmtG(c.v)}${c.unit ?? ' g'}`}
              </Text>
            </View>
          ))}
        </View>

        <View style={{ marginHorizontal: space.l, marginTop: space.l }}>
          <MealKeys date={p.date} meal={meal.id} entries={entries} onChanged={reload} />
        </View>

        <SectionHead title="Foods" meta={entries.length ? `${entries.length}` : undefined} />
        {entries.map((l) => (
          <FoodRow key={l.id} log={l} onDelete={() => deleteWithUndo(`f${l.id}`, l.name, () => deleteLog(db, l.id))} />
        ))}
        {!entries.length ? <Text style={{ ...type.small, paddingHorizontal: space.l }}>Nothing in {meal.label.toLowerCase()} yet. Photograph it, scan a barcode, or search Open Food Facts.</Text> : null}
        {entries.some((e) => e.planned) ? (
          <KeyRow
            tone="black"
            title={`Ate ${meal.label.toLowerCase()}?`}
            sub="Confirm the planned foods, adjust portions"
            onPress={() =>
              router.push({
                pathname: '/food-confirm',
                params: { date: p.date, meal: meal.id },
              })
            }
          />
        ) : null}

        <SectionHead title="Last 7 days" meta={`avg ${Math.round(avgLogged(kcalWeek))} kcal · ${Math.round(avgLogged(proteinWeek))} g protein`} />
        <BarChart values={kcalWeek} labels={dates.map((d) => fromYmd(d).toLocaleDateString('en-GB', { weekday: 'narrow' }))} unit="kcal" height={110} />
      </ChartScrollView>
    </>
  );
}
